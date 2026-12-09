use std::fs;

use chrono::NaiveDate;
use mathom_core::{
    AttachmentKind, Error, ItemFilter, ItemInput, NewPlace, PlaceChanges, PlaceKind, Store,
};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()
}

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    assert!(store.seed_sample(today()).unwrap());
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

fn names(items: &[mathom_core::ItemSummary]) -> Vec<&str> {
    items.iter().map(|i| i.name.as_str()).collect()
}

#[test]
fn a_new_library_has_one_empty_home() {
    let dir = TempDir::new().unwrap();
    let store = Store::open(dir.path()).unwrap();
    let places = store.places().unwrap();
    assert_eq!(places.len(), 1);
    assert_eq!(places[0].kind, PlaceKind::Home);
    assert!(dir.path().join("mathom.db").exists());
    assert!(dir.path().join("files").is_dir());

    // Opening again runs no migrations twice and adds no second home.
    drop(store);
    let store = Store::open(dir.path()).unwrap();
    assert_eq!(store.places().unwrap().len(), 1);
}

#[test]
fn sample_data_seeds_once() {
    let (_dir, mut store) = sample();
    let overview = store.overview(today()).unwrap();
    assert_eq!(overview.item_count, 12);
    assert_eq!(overview.room_count, 7);
    assert_eq!(overview.total_value_cents, 706_700);
    assert_eq!(overview.currency, "EUR");
    assert_eq!(names(&overview.ending_soon), ["Cordless drill", "Laptop"]);
    assert_eq!(overview.recent[0].name, "Winter jacket");
    assert!(
        !store.seed_sample(today()).unwrap(),
        "a library with data is left alone"
    );
}

#[test]
fn items_know_where_they_are() {
    let (_dir, store) = sample();
    let office = place_id(&store, "Office");
    let in_office = store
        .items(&ItemFilter {
            place_id: Some(office.clone()),
        })
        .unwrap();
    assert_eq!(
        names(&in_office),
        [
            "27-inch monitor",
            "HDMI cables (4)",
            "Laptop",
            "Mirrorless camera"
        ]
    );
    let camera = in_office
        .iter()
        .find(|i| i.name == "Mirrorless camera")
        .unwrap();
    let path: Vec<&str> = camera.place_path.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(path, ["Home", "Office", "Bookshelf", "Camera bag"]);
    assert_eq!(camera.room_id.as_deref(), Some(office.as_str()));

    let places = store.places().unwrap();
    let bookshelf = places.iter().find(|p| p.name == "Bookshelf").unwrap();
    assert_eq!(bookshelf.item_count, 0);
    assert_eq!(bookshelf.total_count, 2);
    assert!(bookshelf.pin.is_some());
    let room = places.iter().find(|p| p.name == "Office").unwrap();
    assert!(room.rect.is_some());
    assert_eq!(room.total_count, 4);
}

#[test]
fn search_matches_names_tags_places_and_details() {
    let (_dir, store) = sample();
    let found = |q: &str| names(&store.search(q).unwrap().items).join(", ");
    assert_eq!(found("camera"), "Mirrorless camera");
    assert_eq!(found("cam"), "Mirrorless camera");
    assert_eq!(found("drill"), "Cordless drill");
    assert_eq!(found("tools box"), "Cordless drill");
    assert_eq!(found("coffee"), "Espresso machine");
    assert_eq!(found("4821"), "Laptop");
    let mut chargers: Vec<String> = store
        .search("charger")
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.name)
        .collect();
    chargers.sort();
    assert_eq!(chargers, ["Cordless drill", "Laptop"]);
    assert!(found("office").contains("Laptop"));
    assert!(found("warranty").contains("Road bike"));
    assert!(!found("warranty").contains("Sofa"));
    assert_eq!(found("nothing like this"), "");
    assert_eq!(found("  \"* "), "");

    let places = store.search("box").unwrap().places;
    let place_names: Vec<&str> = places.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(place_names, ["Cables box", "Tools box"]);
    let desk = store.search("office desk").unwrap().places;
    assert_eq!(desk.len(), 1);
    assert_eq!(desk[0].name, "Desk");
}

#[test]
fn search_follows_edits_and_moves() {
    let (_dir, mut store) = sample();
    let drill = store.search("drill").unwrap().items.remove(0);
    let mut item = store.item(&drill.id).unwrap();
    assert_eq!(item.summary.tags, ["Tools"]);

    let input = ItemInput {
        name: "Hammer drill".into(),
        place_id: item.summary.place_id.take(),
        tags: vec!["Tools".into(), "Loud".into(), "tools".into()],
        ..Default::default()
    };
    let updated = store.update_item(&drill.id, input).unwrap();
    assert_eq!(updated.summary.tags, ["Loud", "Tools"]);
    assert_eq!(updated.serial, None, "updates replace every field");
    assert_eq!(
        names(&store.search("loud").unwrap().items),
        ["Hammer drill"]
    );

    // Renaming a place re-indexes what's inside it.
    let tools_box = place_id(&store, "Tools box");
    store
        .update_place(
            &tools_box,
            PlaceChanges {
                name: Some("Red toolbox".into()),
                parent_id: None,
            },
        )
        .unwrap();
    assert_eq!(
        names(&store.search("red toolbox").unwrap().items),
        ["Hammer drill"]
    );

    // So does moving it.
    let office = place_id(&store, "Office");
    store
        .update_place(
            &tools_box,
            PlaceChanges {
                name: None,
                parent_id: Some(office),
            },
        )
        .unwrap();
    assert_eq!(
        names(&store.search("office hammer").unwrap().items),
        ["Hammer drill"]
    );
}

#[test]
fn places_nest_in_order() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    let garage = place_id(&store, "Garage");
    let wall_rack = place_id(&store, "Wall rack");

    let attic = store
        .create_place(NewPlace {
            parent_id: Some(home.clone()),
            kind: PlaceKind::Room,
            name: " Attic ".into(),
            position: None,
        })
        .unwrap();
    assert_eq!(attic.name, "Attic");
    assert_eq!(attic.room_id.as_deref(), Some(attic.id.as_str()));

    let refused =
        |result: mathom_core::Result<mathom_core::Place>| matches!(result, Err(Error::Invalid(_)));
    assert!(refused(store.create_place(NewPlace {
        parent_id: Some(wall_rack.clone()),
        kind: PlaceKind::Room,
        name: "Nope".into(),
        position: None,
    })));
    assert!(refused(store.create_place(NewPlace {
        parent_id: Some(home.clone()),
        kind: PlaceKind::Furniture,
        name: "Nope".into(),
        position: None,
    })));
    assert!(refused(store.create_place(NewPlace {
        parent_id: None,
        kind: PlaceKind::Container,
        name: "Nope".into(),
        position: None,
    })));
    assert!(refused(store.create_place(NewPlace {
        parent_id: Some(garage.clone()),
        kind: PlaceKind::Container,
        name: "  ".into(),
        position: None,
    })));

    let crate_box = store
        .create_place(NewPlace {
            parent_id: Some(garage.clone()),
            kind: PlaceKind::Container,
            name: "Crate".into(),
            position: None,
        })
        .unwrap();
    let inner = store
        .create_place(NewPlace {
            parent_id: Some(crate_box.id.clone()),
            kind: PlaceKind::Container,
            name: "Pouch".into(),
            position: None,
        })
        .unwrap();
    // A place can't move inside itself.
    assert!(refused(store.update_place(
        &crate_box.id,
        PlaceChanges {
            name: None,
            parent_id: Some(inner.id.clone())
        }
    )));
}

#[test]
fn places_that_hold_things_cant_be_deleted() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    let bathroom = place_id(&store, "Bathroom");
    let office = place_id(&store, "Office");
    let desk = place_id(&store, "Desk");

    assert!(matches!(store.delete_place(&home), Err(Error::Invalid(_))));
    assert!(matches!(
        store.delete_place(&office),
        Err(Error::Invalid(_))
    ));
    assert!(matches!(store.delete_place(&desk), Err(Error::Invalid(_))));
    store.delete_place(&bathroom).unwrap();
    assert!(store.places().unwrap().iter().all(|p| p.name != "Bathroom"));
}

#[test]
fn items_are_validated() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let invalid = |input: ItemInput| {
        matches!(
            Store::open(dir.path()).unwrap().create_item(input),
            Err(Error::Invalid(_))
        )
    };
    assert!(invalid(ItemInput {
        name: "   ".into(),
        ..Default::default()
    }));
    assert!(invalid(ItemInput {
        name: "Lamp".into(),
        price_cents: Some(-1),
        ..Default::default()
    }));
    assert!(invalid(ItemInput {
        name: "Lamp".into(),
        purchased_on: Some("12/02/2024".into()),
        ..Default::default()
    }));
    assert!(invalid(ItemInput {
        name: "Lamp".into(),
        currency: Some("EURO".into()),
        ..Default::default()
    }));
    assert!(matches!(
        store.create_item(ItemInput {
            name: "Lamp".into(),
            place_id: Some("missing".into()),
            ..Default::default()
        }),
        Err(Error::NotFound(_))
    ));

    let lamp = store
        .create_item(ItemInput {
            name: " Desk lamp ".into(),
            price_cents: Some(4_999),
            currency: Some("ron".into()),
            purchased_on: Some("2025-03-01".into()),
            serial: Some("  ".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(lamp.summary.name, "Desk lamp");
    assert_eq!(lamp.summary.currency.as_deref(), Some("RON"));
    assert_eq!(lamp.serial, None);
    assert!(lamp.summary.place_path.is_empty());
}

#[test]
fn attachments_are_copied_into_the_library() {
    let (dir, mut store) = sample();
    let outside = TempDir::new().unwrap();
    let photo = outside.path().join("Laptop front.JPG");
    let receipt = outside.path().join("Receipt.pdf");
    let notes = outside.path().join("notes.txt");
    fs::write(&photo, b"not really a jpeg").unwrap();
    fs::write(&receipt, b"%PDF-1.7").unwrap();
    fs::write(&notes, b"hello").unwrap();

    let laptop = store.search("laptop").unwrap().items.remove(0);
    let added = store
        .add_attachment(&laptop.id, AttachmentKind::Photo, &photo)
        .unwrap();
    assert!(added.path.starts_with(dir.path().to_str().unwrap()));
    assert!(added.path.ends_with(".jpg"));
    assert_eq!(added.file_name, "Laptop front.JPG");
    assert_eq!(fs::read(&added.path).unwrap(), b"not really a jpeg");

    let file = store
        .add_attachment(&laptop.id, AttachmentKind::File, &receipt)
        .unwrap();
    assert_eq!(file.label.as_deref(), Some("Receipt"));
    assert_eq!(file.mime.as_deref(), Some("application/pdf"));
    assert!(matches!(
        store.add_attachment(&laptop.id, AttachmentKind::Photo, &notes),
        Err(Error::Invalid(_))
    ));

    let item = store.item(&laptop.id).unwrap();
    assert_eq!(item.photos.len(), 1);
    assert_eq!(item.files.len(), 1);
    assert_eq!(item.summary.cover.as_deref(), Some(added.path.as_str()));
    assert!(photo.exists(), "the original stays where it was");

    store.remove_attachment(&added.id).unwrap();
    assert!(!std::path::Path::new(&added.path).exists());
    assert_eq!(store.item(&laptop.id).unwrap().summary.cover, None);

    store.delete_item(&laptop.id).unwrap();
    assert!(!std::path::Path::new(&file.path).exists());
    assert!(!dir.path().join("files").join(&laptop.id).exists());
    assert!(matches!(store.item(&laptop.id), Err(Error::NotFound(_))));
    assert!(store.search("laptop").unwrap().items.is_empty());
}

#[test]
fn home_stats_add_up_the_library() {
    let (_dir, mut store) = sample();
    let stats = store.home_stats(today()).unwrap();
    assert_eq!(stats.item_count, 12);
    assert_eq!(stats.currency, "EUR");

    assert_eq!(stats.rooms.len(), 7);
    let office = place_id(&store, "Office");
    let room = |stats: &mathom_core::HomeStats, id: &str| {
        stats.rooms.iter().find(|r| r.id == id).unwrap().clone()
    };
    let o = room(&stats, &office);
    assert_eq!((o.count, o.value_cents, o.without_photo), (4, 300_200, 4));
    let bathroom = room(&stats, &place_id(&store, "Bathroom"));
    assert_eq!((bathroom.count, bathroom.value_cents), (0, 0));

    // A year ahead, and what ended in the last 90 days (none in the sample).
    assert_eq!(
        names(&stats.warranties),
        ["Cordless drill", "Laptop", "Vacuum cleaner", "Projector"]
    );
    assert_eq!(stats.value.total_cents, 706_700);
    assert_eq!(stats.value.with_receipt_cents, 0);
    assert_eq!(stats.value.under_warranty_cents, 419_400);

    let missing = |stats: &mathom_core::HomeStats, kind: mathom_core::GapKind| {
        stats.gaps.iter().find(|g| g.kind == kind).unwrap().clone()
    };
    let photo = missing(&stats, mathom_core::GapKind::Photo);
    assert_eq!(photo.missing, 12);
    assert_eq!(
        names(&photo.some),
        ["Winter jacket", "Espresso machine", "Road bike"]
    );
    assert_eq!(missing(&stats, mathom_core::GapKind::Receipt).missing, 12);
    assert_eq!(missing(&stats, mathom_core::GapKind::Price).missing, 0);
    assert_eq!(missing(&stats, mathom_core::GapKind::Place).missing, 0);
    assert!(stats.photos.is_empty());

    // A photo and a receipt for the laptop.
    let outside = TempDir::new().unwrap();
    let front = outside.path().join("front.jpg");
    let receipt = outside.path().join("invoice-0412.pdf");
    fs::write(&front, b"not really a jpeg").unwrap();
    fs::write(&receipt, b"%PDF-1.7").unwrap();
    let laptop = store.search("laptop").unwrap().items.remove(0);
    store
        .add_attachment(&laptop.id, AttachmentKind::Photo, &front)
        .unwrap();
    store
        .add_attachment(&laptop.id, AttachmentKind::File, &receipt)
        .unwrap();

    let stats = store.home_stats(today()).unwrap();
    assert_eq!(names(&stats.photos), ["Laptop"]);
    assert!(stats.photos[0].cover.is_some());
    assert_eq!(stats.value.with_receipt_cents, 149_900);
    assert_eq!(missing(&stats, mathom_core::GapKind::Photo).missing, 11);
    assert_eq!(missing(&stats, mathom_core::GapKind::Receipt).missing, 11);
    assert_eq!(room(&stats, &office).without_photo, 3);

    // The same picks all day.
    assert_eq!(
        names(&store.home_stats(today()).unwrap().photos),
        names(&stats.photos)
    );
}

#[test]
fn furniture_moved_to_another_room_leaves_its_old_spot_behind() {
    let (_dir, mut store) = sample();
    let pinned = |store: &Store, name: &str| {
        store
            .places()
            .unwrap()
            .into_iter()
            .find(|p| p.name == name)
            .unwrap()
            .pin
    };
    assert!(pinned(&store, "Wardrobe").is_some());

    // Into another room: its spot was on the bedroom's floor, so it goes.
    let wardrobe = place_id(&store, "Wardrobe");
    let moved = store
        .update_place(
            &wardrobe,
            PlaceChanges {
                name: None,
                parent_id: Some(place_id(&store, "Hallway")),
            },
        )
        .unwrap();
    assert_eq!(moved.room_id, Some(place_id(&store, "Hallway")));
    assert_eq!(moved.pin, None);

    // Furniture that stays in its room keeps its spot.
    assert!(pinned(&store, "Desk").is_some());
    store
        .update_place(
            &place_id(&store, "Desk"),
            PlaceChanges {
                name: Some("Writing desk".into()),
                parent_id: Some(place_id(&store, "Office")),
            },
        )
        .unwrap();
    assert!(pinned(&store, "Writing desk").is_some());
}
