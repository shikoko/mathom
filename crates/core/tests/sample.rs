use std::fs;

use chrono::NaiveDate;
use mathom_core::{AttachmentKind, Error, ItemInput, NewPlace, PlaceKind, Store};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 9).unwrap()
}

fn home_id(store: &Store) -> String {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == PlaceKind::Home)
        .unwrap()
        .id
}

#[test]
fn a_new_library_can_load_the_sample_to_look_around() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    assert!(!store.overview(today()).unwrap().sample);

    store.load_sample(today()).unwrap();
    let overview = store.overview(today()).unwrap();
    assert!(overview.sample);
    assert_eq!(overview.item_count, 12);
    assert_eq!(overview.room_count, 7);

    // It goes in once, and only into an empty library.
    assert!(matches!(store.load_sample(today()), Err(Error::Invalid(_))));
}

#[test]
fn the_sample_only_goes_into_an_empty_library() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let home = home_id(&store);
    store
        .create_place(NewPlace {
            parent_id: Some(home),
            kind: PlaceKind::Room,
            name: "Attic".into(),
            position: None,
        })
        .unwrap();
    assert!(matches!(store.load_sample(today()), Err(Error::Invalid(_))));
    assert!(!store.is_sample().unwrap());
}

#[test]
fn clearing_the_sample_leaves_an_empty_home() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.load_sample(today()).unwrap();

    // Something added while looking around goes too, files and all.
    let garage = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Garage")
        .unwrap();
    let ladder = store
        .create_item(ItemInput {
            name: "Ladder".into(),
            place_id: Some(garage.id),
            ..Default::default()
        })
        .unwrap();
    let outside = TempDir::new().unwrap();
    let manual = outside.path().join("Ladder manual.pdf");
    fs::write(&manual, b"%PDF-1.7").unwrap();
    store
        .add_attachment(&ladder.summary.id, AttachmentKind::File, &manual)
        .unwrap();
    assert!(store.files_dir().join(&ladder.summary.id).exists());

    store.clear_sample().unwrap();
    let overview = store.overview(today()).unwrap();
    assert!(!overview.sample);
    assert_eq!(overview.item_count, 0);
    assert_eq!(overview.room_count, 0);
    let places = store.places().unwrap();
    assert_eq!(places.len(), 1);
    assert_eq!(places[0].kind, PlaceKind::Home);
    assert!(store.search("drill").unwrap().items.is_empty());
    assert!(!store.files_dir().join(&ladder.summary.id).exists());

    // There's nothing left to clear, and the sample can be loaded again.
    assert!(matches!(store.clear_sample(), Err(Error::Invalid(_))));
    store.load_sample(today()).unwrap();
}

#[test]
fn a_library_that_was_not_loaded_as_the_sample_is_never_cleared() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    // Development builds seed the sample without marking it.
    assert!(store.seed_sample(today()).unwrap());
    assert!(!store.overview(today()).unwrap().sample);
    assert!(matches!(store.clear_sample(), Err(Error::Invalid(_))));
    assert_eq!(store.overview(today()).unwrap().item_count, 12);
}
