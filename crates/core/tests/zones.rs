use chrono::NaiveDate;
use mathom_core::{
    Error, ItemInput, NewPlace, Place, PlaceChanges, PlaceKind, PlanInput, Point, Rect, Store,
};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let today = NaiveDate::from_ymd_opt(2026, 12, 9).unwrap();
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

fn new_place(parent: &str, kind: PlaceKind, name: &str) -> NewPlace {
    NewPlace {
        parent_id: Some(parent.to_string()),
        kind,
        name: name.into(),
        position: None,
    }
}

fn invalid<T: std::fmt::Debug>(result: mathom_core::Result<T>) -> bool {
    matches!(result, Err(Error::Invalid(_)))
}

#[test]
fn a_room_can_be_split_into_zones_that_hold_things() {
    let (_dir, mut store) = sample();
    let living = find(&store, "Living room");
    let cabinet = find(&store, "TV cabinet");

    // Zones go in rooms, and nowhere else.
    let home = living.parent_id.clone().unwrap();
    assert!(invalid(store.create_place(new_place(
        &home,
        PlaceKind::Zone,
        "Kitchen"
    ))));
    assert!(invalid(store.create_place(new_place(
        &cabinet.id,
        PlaceKind::Zone,
        "Kitchen"
    ))));
    let kitchen = store
        .create_place(new_place(&living.id, PlaceKind::Zone, "Kitchen"))
        .unwrap();
    assert_eq!(kitchen.room_id.as_deref(), Some(living.id.as_str()));
    assert_eq!(kitchen.zone_id.as_deref(), Some(kitchen.id.as_str()));

    // A zone sits on the plan like a room: a box, or an outline of corners.
    let rect = Rect {
        x: 0.0,
        y: 0.0,
        w: 140.0,
        h: 220.0,
    };
    let saved = store
        .set_place_plan(
            &kitchen.id,
            PlanInput {
                rect: Some(rect),
                outline: None,
                pin: None,
            },
        )
        .unwrap();
    assert_eq!(saved.rect, Some(rect));
    let corners: Vec<Point> = [(0.0, 0.0), (140.0, 0.0), (140.0, 220.0), (0.0, 120.0)]
        .iter()
        .map(|&(x, y)| Point { x, y })
        .collect();
    let saved = store
        .set_place_plan(
            &kitchen.id,
            PlanInput {
                rect: None,
                outline: Some(corners.clone()),
                pin: None,
            },
        )
        .unwrap();
    assert_eq!(saved.outline, Some(corners));

    // Furniture and things can go in it, and search finds them by its name.
    let fridge = store
        .create_place(new_place(&kitchen.id, PlaceKind::Furniture, "Fridge"))
        .unwrap();
    assert_eq!(fridge.room_id.as_deref(), Some(living.id.as_str()));
    assert_eq!(fridge.zone_id.as_deref(), Some(kitchen.id.as_str()));
    store
        .update_place(
            &cabinet.id,
            PlaceChanges {
                parent_id: Some(kitchen.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();
    let kettle = store
        .create_item(ItemInput {
            name: "Kettle".into(),
            place_id: Some(kitchen.id.clone()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(kettle.summary.zone_id.as_deref(), Some(kitchen.id.as_str()));
    assert_eq!(kettle.summary.room_id.as_deref(), Some(living.id.as_str()));
    let found: Vec<String> = store
        .search("kitchen")
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.name)
        .collect();
    assert!(found.contains(&"Kettle".to_string()));
    assert!(found.contains(&"Projector".to_string()), "{found:?}");

    // A zone is only part of its room: deleting it gives what's in it back
    // to the room.
    store.delete_place(&kitchen.id).unwrap();
    assert_eq!(
        find(&store, "Fridge").parent_id.as_deref(),
        Some(living.id.as_str())
    );
    assert_eq!(find(&store, "TV cabinet").zone_id, None);
    let kettle = store.item(&kettle.summary.id).unwrap();
    assert_eq!(kettle.summary.place_id.as_deref(), Some(living.id.as_str()));
    assert_eq!(kettle.summary.zone_id, None);
    assert!(
        store
            .search("kitchen")
            .unwrap()
            .items
            .iter()
            .all(|i| i.name != "Kettle")
    );
}
