//! Changes to several places saved as one, and naming the ground floor.

use chrono::NaiveDate;
use mathom_core::{Error, NewPlace, Place, PlaceEdit, PlaceKind, PlanInput, Point, Rect, Store};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let today = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
    assert!(store.seed_sample(today).unwrap());
    (dir, store)
}

fn find(store: &Store, name: &str) -> Place {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == name)
        .unwrap_or_else(|| panic!("no place called {name}"))
}

fn rect(x: f64, y: f64, w: f64, h: f64) -> PlanInput {
    PlanInput {
        rect: Some(Rect { x, y, w, h }),
        ..Default::default()
    }
}

fn pin(x: f64, y: f64) -> PlanInput {
    PlanInput {
        pin: Some(Point { x, y }),
        ..Default::default()
    }
}

fn plan(id: &str, plan: PlanInput) -> PlaceEdit {
    PlaceEdit {
        id: id.to_string(),
        plan: Some(plan),
        ..Default::default()
    }
}

#[test]
fn a_room_and_its_furniture_move_together() {
    let (_dir, mut store) = sample();
    let office = find(&store, "Office");
    let desk = find(&store, "Desk");
    let r = office.rect.unwrap();
    let p = desk.pin.unwrap();

    store
        .edit_places(vec![
            plan(&office.id, rect(r.x + 200.0, r.y, r.w, r.h)),
            plan(&desk.id, pin(p.x + 200.0, p.y)),
        ])
        .unwrap();

    assert_eq!(find(&store, "Office").rect.unwrap().x, r.x + 200.0);
    assert_eq!(find(&store, "Desk").pin.unwrap().x, p.x + 200.0);
}

#[test]
fn if_one_change_cant_be_made_none_are() {
    let (_dir, mut store) = sample();
    let office = find(&store, "Office");
    let desk = find(&store, "Desk");
    let r = office.rect.unwrap();

    let result = store.edit_places(vec![
        plan(&office.id, rect(r.x + 200.0, r.y, r.w, r.h)),
        plan(&desk.id, pin(f64::NAN, 0.0)),
    ]);

    assert!(matches!(result, Err(Error::Invalid(_))), "{result:?}");
    assert_eq!(find(&store, "Office").rect, office.rect);
    assert_eq!(find(&store, "Desk").pin, desk.pin);
}

#[test]
fn furniture_taken_to_another_room_keeps_the_spot_it_is_given() {
    let (_dir, mut store) = sample();
    let desk = find(&store, "Desk");
    let living = find(&store, "Living room");

    store
        .edit_places(vec![PlaceEdit {
            id: desk.id.clone(),
            parent_id: Some(living.id.clone()),
            plan: Some(pin(40.0, 60.0)),
            ..Default::default()
        }])
        .unwrap();

    let desk = find(&store, "Desk");
    assert_eq!(desk.parent_id.as_deref(), Some(living.id.as_str()));
    assert_eq!(desk.pin, Some(Point { x: 40.0, y: 60.0 }));
}

#[test]
fn what_is_on_moved_furniture_is_found_in_its_new_room() {
    let (_dir, mut store) = sample();
    let desk = find(&store, "Desk");
    let living = find(&store, "Living room");
    let laptop_in_living = |store: &mut Store| {
        let found = store.search("living").unwrap();
        found.items.iter().any(|i| i.name == "Laptop")
    };
    assert!(!laptop_in_living(&mut store));

    store
        .edit_places(vec![PlaceEdit {
            id: desk.id.clone(),
            parent_id: Some(living.id.clone()),
            name: Some("Writing desk".into()),
            ..Default::default()
        }])
        .unwrap();

    assert_eq!(find(&store, "Writing desk").id, desk.id);
    assert!(laptop_in_living(&mut store));
}

#[test]
fn naming_the_ground_floor_makes_one_level_holding_the_rooms() {
    let (_dir, mut store) = sample();
    let home = find(&store, "Home");

    let level = store.name_ground_floor(&home.id, "Street level").unwrap();

    let levels: Vec<_> = store
        .places()
        .unwrap()
        .into_iter()
        .filter(|p| p.kind == PlaceKind::Level)
        .collect();
    assert_eq!(levels.len(), 1);
    assert_eq!(levels[0].name, "Street level");
    assert_eq!(levels[0].id, level.id);
    assert_eq!(
        find(&store, "Office").level_id.as_deref(),
        Some(level.id.as_str())
    );
    // Only once: after that, levels are renamed like any place.
    assert!(matches!(
        store.name_ground_floor(&home.id, "Again"),
        Err(Error::Invalid(_))
    ));
}

#[test]
fn naming_the_ground_floor_of_an_empty_home_makes_its_first_level() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let home = store.places().unwrap().remove(0);
    store.name_ground_floor(&home.id, "Ground").unwrap();
    store
        .create_place(NewPlace {
            parent_id: Some(find(&store, "Ground").id),
            kind: PlaceKind::Room,
            name: "Den".into(),
            position: None,
        })
        .unwrap();
    assert_eq!(
        find(&store, "Den").level_id,
        Some(find(&store, "Ground").id)
    );
}
