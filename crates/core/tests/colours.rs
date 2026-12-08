use chrono::NaiveDate;
use mathom_core::{Error, Place, PlaceKind, Store};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    assert!(
        store
            .seed_sample(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap())
            .unwrap()
    );
    (dir, store)
}

fn find(store: &Store, kind: PlaceKind) -> Place {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == kind)
        .unwrap()
}

#[test]
fn rooms_take_a_swatch_or_a_custom_colour() {
    let (_dir, mut store) = sample();
    let room = find(&store, PlaceKind::Room);
    assert_eq!(room.color, None);

    let teal = store
        .set_place_color(&room.id, Some(" Teal ".into()))
        .unwrap();
    assert_eq!(teal.color.as_deref(), Some("teal"));

    let custom = store
        .set_place_color(&room.id, Some("#3A7BFF".into()))
        .unwrap();
    assert_eq!(custom.color.as_deref(), Some("#3a7bff"));
    assert_eq!(
        store.place(&room.id).unwrap().color.as_deref(),
        Some("#3a7bff")
    );

    let cleared = store.set_place_color(&room.id, Some("".into())).unwrap();
    assert_eq!(cleared.color, None);
    let cleared = store.set_place_color(&room.id, None).unwrap();
    assert_eq!(cleared.color, None);
}

#[test]
fn odd_colours_and_other_places_are_refused() {
    let (_dir, mut store) = sample();
    let room = find(&store, PlaceKind::Room);
    for bad in ["red-ish", "#12345", "#gggggg", "rgb(1,2,3)"] {
        let error = store
            .set_place_color(&room.id, Some(bad.into()))
            .unwrap_err();
        assert!(matches!(error, Error::Invalid(_)), "{bad} was accepted");
    }
    let furniture = find(&store, PlaceKind::Furniture);
    assert!(matches!(
        store.set_place_color(&furniture.id, Some("teal".into())),
        Err(Error::Invalid(_))
    ));
    assert!(matches!(
        store.set_place_color("nope", Some("teal".into())),
        Err(Error::NotFound(_))
    ));
}
