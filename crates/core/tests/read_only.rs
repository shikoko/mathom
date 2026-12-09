//! Opening a library only to read it, as the server AI apps talk to does.

use chrono::NaiveDate;
use mathom_core::{Error, ItemInput, Store};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()
}

fn sample() -> TempDir {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    dir
}

#[test]
fn a_missing_library_is_not_made() {
    let dir = TempDir::new().unwrap();
    assert!(matches!(
        Store::open_read_only(dir.path()),
        Err(Error::NoLibrary)
    ));
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn reads_a_closed_library_and_cannot_change_it() {
    let dir = sample();
    let mut store = Store::open_read_only(dir.path()).unwrap();
    assert!(!store.search("camera").unwrap().items.is_empty());
    assert!(!store.places().unwrap().is_empty());
    assert!(store.set_shares_with_ai_apps(true).is_err());
    assert!(
        store
            .create_item(ItemInput {
                name: "Kettle".into(),
                ..Default::default()
            })
            .is_err()
    );
}

#[test]
fn sees_what_the_app_writes_while_both_are_open() {
    let dir = sample();
    let mut app = Store::open(dir.path()).unwrap();
    let reader = Store::open_read_only(dir.path()).unwrap();
    assert!(!reader.shares_with_ai_apps().unwrap());

    app.set_shares_with_ai_apps(true).unwrap();
    app.create_item(ItemInput {
        name: "Quokka lamp".into(),
        ..Default::default()
    })
    .unwrap();
    assert!(reader.shares_with_ai_apps().unwrap());
    assert_eq!(reader.search("quokka").unwrap().items.len(), 1);

    app.set_shares_with_ai_apps(false).unwrap();
    assert!(!reader.shares_with_ai_apps().unwrap());
}

#[test]
fn a_library_from_another_version_is_refused() {
    let dir = sample();
    let conn = rusqlite::Connection::open(dir.path().join("mathom.db")).unwrap();
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap();

    conn.pragma_update(None, "user_version", version - 1)
        .unwrap();
    assert!(matches!(
        Store::open_read_only(dir.path()),
        Err(Error::TooOld)
    ));
    conn.pragma_update(None, "user_version", version + 1)
        .unwrap();
    assert!(matches!(
        Store::open_read_only(dir.path()),
        Err(Error::TooNew)
    ));
}

#[test]
fn lists_warranties_ending_in_a_window_soonest_first() {
    let dir = sample();
    let store = Store::open_read_only(dir.path()).unwrap();
    let until = today().checked_add_days(chrono::Days::new(365)).unwrap();
    let ending = store.warranties_ending(today(), until).unwrap();
    assert!(!ending.is_empty());
    let dates: Vec<&str> = ending
        .iter()
        .map(|i| i.warranty_until.as_deref().unwrap())
        .collect();
    assert!(dates.windows(2).all(|w| w[0] <= w[1]), "{dates:?}");
    assert!(
        dates
            .iter()
            .all(|d| *d >= "2026-12-08" && *d <= "2027-12-08")
    );
}
