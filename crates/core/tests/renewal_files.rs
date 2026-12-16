use std::fs;

use chrono::NaiveDate;
use mathom_core::{RenewalInput, RenewalKind, RenewalVerb, Store};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()
}

fn open() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    (dir, store)
}

fn insurance() -> RenewalInput {
    RenewalInput {
        name: "Home insurance".into(),
        kind: RenewalKind::Insurance,
        date: "2027-03-01".into(),
        verb: RenewalVerb::Renews,
        every: None,
        remind_days: 30,
        place_id: None,
        item_id: None,
        note: None,
    }
}

#[test]
fn files_are_copied_in_and_kept_with_their_renewal() {
    let (dir, mut store) = open();
    let r = store.create_renewal(insurance(), today()).unwrap();
    assert!(r.files.is_empty());
    let original = dir.path().join("Policy schedule.pdf");
    fs::write(&original, b"%PDF pretend").unwrap();

    let file = store.add_renewal_file(&r.id, &original).unwrap();
    fs::remove_file(&original).unwrap();
    assert_eq!(file.file_name, "Policy schedule.pdf");
    assert_eq!(file.mime.as_deref(), Some("application/pdf"));
    assert!(!file.on_item);
    assert_eq!(fs::read(&file.path).unwrap(), b"%PDF pretend");

    let listed = store.renewal(&r.id, today()).unwrap().files;
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, file.id);
    assert_eq!(store.renewal_file(&r.id, &file.id).unwrap().path, file.path);

    // Another renewal can't open it.
    let other = store.create_renewal(insurance(), today()).unwrap();
    assert!(store.renewal_file(&other.id, &file.id).is_err());

    store.remove_renewal_file(&r.id, &file.id).unwrap();
    assert!(store.renewal(&r.id, today()).unwrap().files.is_empty());
    assert!(!fs::exists(&file.path).unwrap());
}

#[test]
fn deleting_a_renewal_deletes_its_files() {
    let (dir, mut store) = open();
    let r = store.create_renewal(insurance(), today()).unwrap();
    let original = dir.path().join("receipt.png");
    fs::write(&original, b"png").unwrap();
    let file = store.add_renewal_file(&r.id, &original).unwrap();
    assert_eq!(file.label.as_deref(), Some("Receipt"));

    store.delete_renewal(&r.id).unwrap();
    assert!(!fs::exists(&file.path).unwrap());
    assert!(store.renewal_file(&r.id, &file.id).is_err());
}

#[test]
fn a_warranty_keeps_its_files_on_its_item() {
    let (dir, mut store) = open();
    let drill = store
        .renewals(today())
        .unwrap()
        .into_iter()
        .find(|r| r.name == "Cordless drill warranty")
        .unwrap();
    let original = dir.path().join("Warranty card.pdf");
    fs::write(&original, b"%PDF card").unwrap();

    let file = store.add_renewal_file(&drill.id, &original).unwrap();
    assert!(file.on_item);
    let item = store.item(drill.item_id.as_deref().unwrap()).unwrap();
    assert!(item.files.iter().any(|f| f.id == file.id));
    let listed = store.renewal(&drill.id, today()).unwrap().files;
    assert!(listed.iter().any(|f| f.id == file.id && f.on_item));
    assert!(store.renewal_file(&drill.id, &file.id).is_ok());
    // It's taken off on the item's page.
    assert!(store.remove_renewal_file(&drill.id, &file.id).is_err());
}

#[test]
fn a_file_must_be_there_and_the_renewal_too() {
    let (dir, mut store) = open();
    let r = store.create_renewal(insurance(), today()).unwrap();
    assert!(
        store
            .add_renewal_file(&r.id, &dir.path().join("gone.pdf"))
            .is_err()
    );
    let original = dir.path().join("policy.pdf");
    fs::write(&original, b"%PDF").unwrap();
    assert!(
        store
            .add_renewal_file("no-such-renewal", &original)
            .is_err()
    );
}
