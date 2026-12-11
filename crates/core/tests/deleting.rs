use chrono::NaiveDate;
use mathom_core::{Error, ItemFilter, NewPlace, PlaceKind, Store};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let today = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
    assert!(store.seed_sample(today).unwrap());
    (dir, store)
}

fn place_id(store: &Store, name: &str) -> String {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == name)
        .unwrap_or_else(|| panic!("no place called {name}"))
        .id
}

fn place_of(store: &Store, item: &str) -> Option<String> {
    let items = store.items(&ItemFilter::default()).unwrap();
    let item = items.iter().find(|i| i.name == item).unwrap();
    item.place_id.clone()
}

#[test]
fn a_room_goes_with_its_furniture_and_its_items_stay_unplaced() {
    let (_dir, mut store) = sample();
    let office = place_id(&store, "Office");
    store.delete_place(&office).unwrap();

    let names: Vec<String> = store
        .places()
        .unwrap()
        .into_iter()
        .map(|p| p.name)
        .collect();
    for gone in ["Office", "Desk", "Bookshelf", "Camera bag", "Cables box"] {
        assert!(!names.iter().any(|n| n == gone), "{gone} is still there");
    }
    // The things that were in it are still in the library, with no place.
    for item in [
        "Laptop",
        "27-inch monitor",
        "Mirrorless camera",
        "HDMI cables (4)",
    ] {
        assert_eq!(place_of(&store, item), None, "{item} kept a place");
    }
    // Everything else is where it was.
    assert_eq!(
        place_of(&store, "Sofa"),
        Some(place_id(&store, "Living room"))
    );
    // Search no longer finds them by the room they were in.
    let found = store.search("office").unwrap();
    assert!(found.items.is_empty());
    assert_eq!(store.search("laptop").unwrap().items.len(), 1);
}

#[test]
fn a_level_goes_with_its_rooms() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    let upstairs = store
        .create_place(NewPlace {
            parent_id: Some(home.clone()),
            kind: PlaceKind::Level,
            name: "Upstairs".into(),
            position: None,
        })
        .unwrap();
    let ground = place_id(&store, "Ground floor");
    store.delete_place(&ground).unwrap();

    let places = store.places().unwrap();
    assert!(places.iter().all(|p| p.kind != PlaceKind::Room));
    assert!(places.iter().any(|p| p.id == upstairs.id));
    let items = store.items(&ItemFilter::default()).unwrap();
    assert_eq!(items.len(), 12);
    assert!(items.iter().all(|i| i.place_id.is_none()));
}

#[test]
fn the_last_home_stays() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    assert!(matches!(store.delete_place(&home), Err(Error::Invalid(_))));
}
