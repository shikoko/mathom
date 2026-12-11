//! A copy of the library is saved before an older one is updated.

use std::fs;
use std::path::{Path, PathBuf};

use mathom_core::{BACKUPS_DIR, Error, ItemInput, Store};
use rusqlite::Connection;
use tempfile::TempDir;

/// A library as the first version of MATHOM left it, with one item.
fn first_version() -> TempDir {
    let dir = TempDir::new().unwrap();
    let conn = Connection::open(dir.path().join("mathom.db")).unwrap();
    conn.execute_batch(include_str!("../migrations/001_initial.sql"))
        .unwrap();
    conn.execute_batch(
        "PRAGMA user_version = 1;
         INSERT INTO places (id, parent_id, kind, name, position, created_at, updated_at)
         VALUES ('h', NULL, 'home', 'Home', 0, 'now', 'now');
         INSERT INTO items (id, name, place_id, created_at, updated_at)
         VALUES ('i', 'Record player', 'h', 'now', 'now');",
    )
    .unwrap();
    dir
}

fn copies(data_dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(data_dir.join(BACKUPS_DIR)) else {
        return Vec::new();
    };
    let mut found: Vec<_> = entries.map(|e| e.unwrap().path()).collect();
    found.sort();
    found
}

fn name(path: &Path) -> &str {
    path.file_name().unwrap().to_str().unwrap()
}

fn version(db: &Path) -> i64 {
    Connection::open(db)
        .unwrap()
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap()
}

#[test]
fn an_older_library_is_copied_as_it_was_before_it_is_updated() {
    let dir = first_version();
    Store::open(dir.path()).unwrap();

    let saved = copies(dir.path());
    assert_eq!(saved.len(), 1);
    assert!(name(&saved[0]).starts_with("mathom-"));
    assert!(name(&saved[0]).ends_with("-v1.db"));
    assert_eq!(version(&saved[0]), 1);
    let item: String = Connection::open(&saved[0])
        .unwrap()
        .query_row("SELECT name FROM items", [], |r| r.get(0))
        .unwrap();
    assert_eq!(item, "Record player");
    // The library itself was updated.
    assert!(version(&dir.path().join("mathom.db")) > 1);
}

#[test]
fn a_new_or_current_library_makes_no_copy() {
    let dir = TempDir::new().unwrap();
    Store::open(dir.path()).unwrap();
    Store::open(dir.path()).unwrap();
    assert!(copies(dir.path()).is_empty());
}

#[test]
fn only_the_newest_three_copies_are_kept() {
    let dir = first_version();
    let backups = dir.path().join(BACKUPS_DIR);
    fs::create_dir_all(&backups).unwrap();
    for stamp in [
        "20260101T000000.000Z",
        "20260102T000000.000Z",
        "20260103T000000.000Z",
    ] {
        fs::write(backups.join(format!("mathom-{stamp}-v1.db")), b"old").unwrap();
    }
    // Left behind by a copy that was cut short.
    fs::write(
        backups.join("mathom-20260104T000000.000Z-v1.db.partial"),
        b"half",
    )
    .unwrap();
    // Not MATHOM's: left alone.
    fs::write(backups.join("notes.txt"), b"mine").unwrap();

    Store::open(dir.path()).unwrap();

    let names: Vec<_> = copies(dir.path())
        .iter()
        .map(|p| name(p).to_string())
        .collect();
    assert_eq!(names.len(), 4, "{names:?}");
    assert_eq!(names[0], "mathom-20260102T000000.000Z-v1.db");
    assert_eq!(names[1], "mathom-20260103T000000.000Z-v1.db");
    assert!(names[2].starts_with("mathom-2") && names[2].ends_with("-v1.db"));
    assert_eq!(names[3], "notes.txt");
}

#[test]
fn a_library_that_cant_be_copied_is_left_as_it_was() {
    let dir = first_version();
    // A file where the folder should be, so nothing can be written there.
    fs::write(dir.path().join(BACKUPS_DIR), b"").unwrap();

    let opened = Store::open(dir.path());
    assert!(
        matches!(opened, Err(Error::Invalid(_))),
        "{:?}",
        opened.err()
    );
    assert_eq!(version(&dir.path().join("mathom.db")), 1);
}

#[test]
fn moving_an_item_into_the_vault_deletes_the_copies() {
    let dir = first_version();
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(copies(dir.path()).len(), 1);

    let (mut vault, _recovery) = store.create_vault("copper kettle stairs").unwrap();
    let passports = store
        .create_item(ItemInput {
            name: "Passports".into(),
            ..Default::default()
        })
        .unwrap();
    store
        .move_into_vault(&mut vault, &passports.summary.id)
        .unwrap();

    assert!(copies(dir.path()).is_empty());
}
