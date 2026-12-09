use std::path::{Path, PathBuf};

use chrono::NaiveDate;
use image::{Rgb, RgbImage};
use mathom_core::{
    AttachmentKind, Detail, Found, ItemFilter, NewSuggestion, PhotoBox, PlaceKind, ScanKind,
    ScanState, Store, SuggestionInput,
};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store
        .seed_sample(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap())
        .unwrap();
    (dir, store)
}

fn photo(dir: &Path) -> PathBuf {
    let path = dir.join("IMG_2041.png");
    RgbImage::from_fn(1200, 800, |x, y| {
        Rgb([(x % 255) as u8, (y % 255) as u8, 90])
    })
    .save(&path)
    .unwrap();
    path
}

fn thing(name: &str) -> NewSuggestion {
    NewSuggestion {
        name: name.into(),
        photo_box: Some(PhotoBox {
            x: 0.1,
            y: 0.1,
            w: 0.3,
            h: 0.4,
        }),
        details: vec![],
        price_cents: None,
        price_seen: false,
        tag: None,
        place_id: None,
        place_why: None,
        sure: 3,
        ask: None,
        leave_out: false,
    }
}

#[test]
fn a_scan_waits_in_the_inbox_until_it_is_gone_through() {
    let (dir, mut store) = sample();
    let source = photo(dir.path());
    let scan = store.create_scan(&source).unwrap();
    assert_eq!(scan.state, ScanState::Scanning);
    assert_eq!(scan.file_name, "IMG_2041.png");
    assert_eq!((scan.width, scan.height), (1200, 800));
    assert!(Path::new(&scan.photo).starts_with(store.scans_dir()));
    assert!(Path::new(&scan.photo).exists());
    assert_eq!(store.inbox_count().unwrap(), 1);

    let room = store
        .place_paths()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == PlaceKind::Furniture)
        .unwrap();
    assert!(room.path.contains(" › "), "{}", room.path);

    let mut headphones = thing("Over-ear headphones");
    headphones.details = vec![
        Detail {
            label: "Brand".into(),
            value: "Marshall".into(),
            seen: false,
        },
        Detail {
            label: "Serial number".into(),
            value: "MJ2-0042".into(),
            seen: true,
        },
        Detail {
            label: "Colour".into(),
            value: "  ".into(),
            seen: true,
        },
    ];
    headphones.price_cents = Some(9900);
    headphones.tag = Some("Electronics".into());
    headphones.place_id = Some(room.id.clone());
    headphones.place_why = Some("Desks hold things like this".into());
    let mut pencil = thing("Mechanical pencil");
    pencil.leave_out = true;
    pencil.sure = 9;
    let mut gone = thing("Lamp");
    gone.place_id = Some("not-a-place".into());

    let scan = store
        .finish_scan(
            &scan.id,
            Found {
                title: Some("Desk flat lay".into()),
                model: "claude-haiku-5-5".into(),
                millis: 6200,
                things: vec![headphones, thing("   "), pencil, gone],
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(scan.state, ScanState::Done);
    assert_eq!(scan.title.as_deref(), Some("Desk flat lay"));
    let names: Vec<_> = scan.suggestions.iter().map(|s| s.name.as_str()).collect();
    assert_eq!(names, ["Over-ear headphones", "Mechanical pencil", "Lamp"]);
    let first = &scan.suggestions[0];
    assert_eq!(first.details.len(), 2, "the empty colour is dropped");
    assert_eq!(first.place_path.last().unwrap().id, room.id);
    assert_eq!(first.currency, "EUR");
    assert_eq!(scan.suggestions[1].sure, 3);
    assert!(scan.suggestions[1].leave_out);
    assert_eq!(
        scan.suggestions[2].place_id, None,
        "unknown places are dropped"
    );

    let items_before = store.items(&ItemFilter::default()).unwrap().len();
    let ids = store
        .settle_scan(
            &scan.id,
            &[first.id.clone(), scan.suggestions[2].id.clone()],
        )
        .unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(
        store.items(&ItemFilter::default()).unwrap().len(),
        items_before + 2
    );
    let item = store.item(&ids[0]).unwrap();
    assert_eq!(item.summary.name, "Over-ear headphones");
    assert_eq!(item.summary.place_id.as_deref(), Some(room.id.as_str()));
    assert_eq!(item.summary.price_cents, Some(9900));
    assert_eq!(item.summary.currency.as_deref(), Some("EUR"));
    assert_eq!(item.summary.tags, ["Electronics"]);
    assert_eq!(item.serial.as_deref(), Some("MJ2-0042"));
    assert_eq!(item.fields.len(), 1);
    assert_eq!(item.fields[0].label, "Brand");
    assert_eq!(item.photos.len(), 1);
    let crop = image::open(&item.photos[0].path).unwrap();
    // 30% x 40% of 1200 x 800, plus a tenth on each side, widened to 4:3.
    assert_eq!((crop.width(), crop.height()), (512, 384));

    assert_eq!(store.inbox_count().unwrap(), 0);
    assert!(
        !Path::new(&scan.photo).exists(),
        "the scan's copy is removed"
    );
    let found = store.search("Marshall").unwrap();
    assert!(found.items.iter().any(|i| i.id == ids[0]));
}

#[test]
fn suggestions_can_be_changed_before_adding() {
    let (dir, mut store) = sample();
    let scan = store.create_scan(&photo(dir.path())).unwrap();
    let mut watch = thing("Watch");
    watch.place_why = Some("Where the photo was taken".into());
    let room = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == PlaceKind::Room)
        .unwrap();
    watch.place_id = Some(room.id.clone());
    let scan = store
        .finish_scan(
            &scan.id,
            Found {
                model: "qwen3-vl:8b".into(),
                things: vec![watch],
                ..Default::default()
            },
        )
        .unwrap();
    let id = scan.suggestions[0].id.clone();

    let same_place = store
        .edit_suggestion(
            &id,
            SuggestionInput {
                name: "Wristwatch".into(),
                place_id: Some(room.id.clone()),
                price_cents: Some(125_000),
                details: vec![Detail {
                    label: "Brand".into(),
                    value: "Longines".into(),
                    seen: true,
                }],
            },
        )
        .unwrap();
    let s = &same_place.suggestions[0];
    assert_eq!(s.name, "Wristwatch");
    assert_eq!(s.place_why.as_deref(), Some("Where the photo was taken"));
    assert_eq!(s.price_cents, Some(125_000));
    assert!(s.price_seen, "a price typed in isn't a guess");

    let elsewhere = store
        .edit_suggestion(
            &id,
            SuggestionInput {
                name: "Wristwatch".into(),
                place_id: None,
                price_cents: Some(125_000),
                details: vec![],
            },
        )
        .unwrap();
    assert_eq!(elsewhere.suggestions[0].place_why, None);
    assert!(
        store
            .edit_suggestion(
                &id,
                SuggestionInput {
                    name: " ".into(),
                    ..Default::default()
                }
            )
            .is_err()
    );
}

#[test]
fn failed_and_unfinished_scans_can_be_tried_again_or_removed() {
    let (dir, mut store) = sample();
    let scan = store.create_scan(&photo(dir.path())).unwrap();
    let failed = store
        .fail_scan(&scan.id, "That key wasn't accepted.")
        .unwrap();
    assert_eq!(failed.state, ScanState::Failed);
    assert_eq!(failed.error.as_deref(), Some("That key wasn't accepted."));
    assert!(store.settle_scan(&scan.id, &["x".into()]).is_err());

    let again = store.restart_scan(&scan.id).unwrap();
    assert_eq!(again.state, ScanState::Scanning);
    assert_eq!(again.error, None);
    store.stop_unfinished_scans().unwrap();
    assert_eq!(store.scan(&scan.id).unwrap().state, ScanState::Failed);

    store.delete_scan(&scan.id).unwrap();
    assert_eq!(store.inbox_count().unwrap(), 0);
    assert!(!Path::new(&scan.photo).exists());
}

#[test]
fn going_through_a_scan_without_ticking_anything_adds_nothing() {
    let (dir, mut store) = sample();
    let scan = store.create_scan(&photo(dir.path())).unwrap();
    let scan = store
        .finish_scan(
            &scan.id,
            Found {
                model: "gpt-6-luna".into(),
                things: vec![thing("Pen")],
                ..Default::default()
            },
        )
        .unwrap();
    let before = store.items(&ItemFilter::default()).unwrap().len();
    assert!(store.settle_scan(&scan.id, &[]).unwrap().is_empty());
    assert_eq!(store.items(&ItemFilter::default()).unwrap().len(), before);
    assert_eq!(store.inbox_count().unwrap(), 0);
}

#[test]
fn things_from_a_receipt_keep_where_and_when_they_were_bought() {
    let (dir, mut store) = sample();
    let scan = store.create_scan(&photo(dir.path())).unwrap();
    let mut kettle = thing("Kettle");
    kettle.price_cents = Some(3999);
    kettle.price_seen = true;
    let scan = store
        .finish_scan(
            &scan.id,
            Found {
                title: Some("Receipt from Currys".into()),
                kind: ScanKind::Receipt,
                shop: Some("Currys".into()),
                bought_on: Some("2026-11-28".into()),
                model: "claude-haiku-5-5".into(),
                things: vec![kettle, thing("Toaster")],
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(scan.kind, ScanKind::Receipt);
    assert_eq!(scan.shop.as_deref(), Some("Currys"));
    assert_eq!(scan.bought_on.as_deref(), Some("2026-11-28"));
    assert_eq!(store.scans().unwrap()[0].kind, ScanKind::Receipt);

    let ids = store
        .settle_scan(&scan.id, &[scan.suggestions[0].id.clone()])
        .unwrap();
    let item = store.item(&ids[0]).unwrap();
    assert_eq!(item.summary.purchased_on.as_deref(), Some("2026-11-28"));
    assert_eq!(item.purchased_from.as_deref(), Some("Currys"));
    assert!(
        item.photos.is_empty(),
        "a line on a receipt isn't a photo of it"
    );
    assert_eq!(item.files.len(), 1);
    let receipt = &item.files[0];
    assert_eq!(receipt.kind, AttachmentKind::File);
    assert_eq!(receipt.label.as_deref(), Some("Receipt"));
    assert_eq!(receipt.file_name, "IMG_2041.jpg");
    let kept = image::open(&receipt.path).unwrap();
    assert_eq!(
        (kept.width(), kept.height()),
        (1200, 800),
        "the whole receipt"
    );
}

#[test]
fn a_date_that_isnt_a_day_is_dropped() {
    let (dir, mut store) = sample();
    let scan = store.create_scan(&photo(dir.path())).unwrap();
    let scan = store
        .finish_scan(
            &scan.id,
            Found {
                kind: ScanKind::Receipt,
                bought_on: Some("28/11/2026".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(scan.bought_on, None);
}
