use std::fs;

use chrono::NaiveDate;
use tempfile::TempDir;

use super::*;
use crate::model::{FieldKind, ItemField, NewPlace, PlaceChanges, PlaceKind};

const PASSPHRASE: &str = "copper kettle stairs";

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 9).unwrap()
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

fn passports(store: &Store) -> ItemInput {
    ItemInput {
        name: "Passports".into(),
        place_id: Some(place_id(store, "Wardrobe")),
        notes: Some("Both expire in 2031".into()),
        tags: vec!["documents".into()],
        fields: vec![ItemField {
            label: "Numbers".into(),
            kind: FieldKind::Text,
            value: "X1234567".into(),
        }],
        ..Default::default()
    }
}

/// Everything on disk for the library, to check nothing leaks in the clear.
fn disk_bytes(dir: &Path) -> Vec<u8> {
    let mut bytes = Vec::new();
    for entry in walk(dir) {
        bytes.extend(fs::read(entry).unwrap());
    }
    bytes
}

fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk(&path));
        } else {
            out.push(path);
        }
    }
    out
}

fn contains(haystack: &[u8], needle: &str) -> bool {
    haystack
        .windows(needle.len())
        .any(|w| w == needle.as_bytes())
}

fn checkpoint(store: &Store) {
    store
        .conn
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
        .unwrap();
}

#[test]
fn a_new_vault_opens_with_its_passphrase_or_recovery_key() {
    let (_dir, mut store) = sample();
    assert!(store.vault_slots().unwrap().is_empty());
    assert!(store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).is_err());

    let (vault, recovery) = store.create_vault(PASSPHRASE).unwrap();
    assert_eq!(vault.count().unwrap(), 0);
    assert_eq!(recovery.len(), 39);
    assert_eq!(
        store.vault_slots().unwrap(),
        [Slot::Passphrase, Slot::Recovery]
    );
    drop(vault);

    assert!(store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).is_ok());
    assert!(store.unlock_vault(Unlock::RecoveryKey(&recovery)).is_ok());
    let wrong = store
        .unlock_vault(Unlock::Passphrase("copper kettle stair"))
        .err()
        .unwrap();
    assert_eq!(wrong.to_string(), "That passphrase doesn't open the vault.");
    assert!(
        store
            .unlock_vault(Unlock::RecoveryKey("7KQ2-M9XA"))
            .is_err()
    );
    assert!(store.create_vault("another passphrase").is_err());
}

#[test]
fn short_passphrases_are_refused() {
    let (_dir, mut store) = sample();
    let error = store.create_vault("short").err().unwrap();
    assert!(error.to_string().starts_with("Use at least 8 characters"));
    assert!(store.vault_slots().unwrap().is_empty());
}

#[test]
fn vault_items_never_reach_the_library() {
    let (dir, mut store) = sample();
    let before = store.overview(today()).unwrap();
    let wardrobe_before = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Wardrobe")
        .unwrap();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let input = passports(&store);
    let item = vault.create_item(&store, input).unwrap();
    assert_eq!(item.summary.name, "Passports");
    assert_eq!(item.summary.place_path.last().unwrap().name, "Wardrobe");
    assert_eq!(item.fields[0].value, "X1234567");

    // The library doesn't know it exists.
    let after = store.overview(today()).unwrap();
    assert_eq!(after.item_count, before.item_count);
    assert_eq!(after.total_value_cents, before.total_value_cents);
    assert!(store.search("passports").unwrap().items.is_empty());
    assert!(
        store
            .items(&ItemFilter::default())
            .unwrap()
            .iter()
            .all(|i| i.name != "Passports")
    );
    let wardrobe = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Wardrobe")
        .unwrap();
    assert_eq!(wardrobe.total_count, wardrobe_before.total_count);

    // The vault finds it, by name, tag, place or field.
    for query in ["pass", "documents", "wardrobe", "x1234567"] {
        assert_eq!(vault.search(query).unwrap().len(), 1, "{query}");
    }
    let places = vault.places().unwrap();
    let bedroom = places.iter().find(|p| p.name == "Bedroom").unwrap();
    assert_eq!(bedroom.total_count, 1);

    // Nothing readable is written anywhere.
    drop(vault);
    checkpoint(&store);
    let disk = disk_bytes(dir.path());
    for text in ["Passports", "2031", "X1234567", "documents"] {
        assert!(!contains(&disk, text), "{text} is on disk");
    }

    // And it's all back after unlocking again.
    let vault = store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).unwrap();
    let back = vault.item(&item.summary.id).unwrap();
    assert_eq!(back.summary.name, "Passports");
    assert_eq!(back.notes.as_deref(), Some("Both expire in 2031"));
    assert_eq!(back.summary.tags, ["documents"]);
    assert_eq!(back.summary.created_at, item.summary.created_at);
}

#[test]
fn moving_into_the_vault_leaves_nothing_behind() {
    let (dir, mut store) = sample();
    let camera = store.search("mirrorless").unwrap().items.remove(0);
    let photo = dir.path().join("camera.jpg");
    fs::write(&photo, b"\xff\xd8 pretend jpeg with SERIAL-CAM-77").unwrap();
    store
        .add_attachment(&camera.id, AttachmentKind::Photo, &photo)
        .unwrap();
    fs::remove_file(&photo).unwrap();
    let serial = store.item(&camera.id).unwrap().serial.unwrap();

    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let id = store.move_into_vault(&mut vault, &camera.id).unwrap();
    assert_ne!(id, camera.id);

    assert!(store.item(&camera.id).is_err());
    assert!(store.search("mirrorless").unwrap().items.is_empty());
    assert!(!dir.path().join("files").join(&camera.id).exists());

    let moved = vault.item(&id).unwrap();
    assert_eq!(moved.summary.name, "Mirrorless camera");
    assert_eq!(moved.serial.as_deref(), Some(serial.as_str()));
    assert_eq!(moved.summary.created_at, camera.created_at);
    assert_eq!(moved.photos.len(), 1);
    let cover = moved.summary.cover.as_deref().unwrap();
    assert!(cover.starts_with(VAULT_PATH), "{cover}");
    let (attachment, bytes) = vault.read_file(&moved.photos[0].id).unwrap();
    assert_eq!(attachment.mime.as_deref(), Some("image/jpeg"));
    assert_eq!(
        bytes.as_slice(),
        b"\xff\xd8 pretend jpeg with SERIAL-CAM-77"
    );

    drop(vault);
    checkpoint(&store);
    let disk = disk_bytes(dir.path());
    for text in ["Mirrorless", "SERIAL-CAM-77", serial.as_str()] {
        assert!(!contains(&disk, text), "{text} is on disk");
    }
}

#[test]
fn moving_out_brings_back_everything() {
    let (dir, mut store) = sample();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let input = passports(&store);
    let item = vault.create_item(&store, input).unwrap();
    let scan = dir.path().join("Passport scan.pdf");
    fs::write(&scan, b"%PDF pretend").unwrap();
    vault
        .add_attachment(&store, &item.summary.id, AttachmentKind::File, &scan)
        .unwrap();
    assert_eq!(walk(&dir.path().join(VAULT_DIR)).len(), 1);

    let back_id = store
        .move_out_of_vault(&mut vault, &item.summary.id)
        .unwrap();
    assert_eq!(vault.count().unwrap(), 0);
    assert!(walk(&dir.path().join(VAULT_DIR)).is_empty());

    let back = store.item(&back_id).unwrap();
    assert_eq!(back.summary.name, "Passports");
    assert_eq!(back.summary.place_path.last().unwrap().name, "Wardrobe");
    assert_eq!(back.summary.tags, ["documents"]);
    assert_eq!(back.fields.len(), 1);
    assert_eq!(back.files.len(), 1);
    assert_eq!(back.files[0].file_name, "Passport scan.pdf");
    assert_eq!(fs::read(&back.files[0].path).unwrap(), b"%PDF pretend");
    assert_eq!(store.search("passports").unwrap().items.len(), 1);
}

#[test]
fn photos_and_files_in_the_vault_are_encrypted() {
    let (dir, mut store) = sample();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let item = vault
        .create_item(
            &store,
            ItemInput {
                name: "Watch".into(),
                ..Default::default()
            },
        )
        .unwrap();
    let photo = dir.path().join("watch.png");
    fs::write(&photo, b"PNG of grandfather's watch").unwrap();
    let added = vault
        .add_attachment(&store, &item.summary.id, AttachmentKind::Photo, &photo)
        .unwrap();
    assert_eq!(added.path, format!("{VAULT_PATH}{}", added.id));
    fs::remove_file(&photo).unwrap();
    assert!(!contains(&disk_bytes(dir.path()), "grandfather"));

    let item_id = vault.remove_attachment(&store, &added.id).unwrap();
    assert_eq!(item_id, item.summary.id);
    assert!(vault.item(&item_id).unwrap().photos.is_empty());
    assert!(walk(&dir.path().join(VAULT_DIR)).is_empty());
    assert!(vault.read_file(&added.id).is_err());
}

#[test]
fn edits_and_deletes_are_saved_straight_away() {
    let (_dir, mut store) = sample();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let input = passports(&store);
    let item = vault.create_item(&store, input).unwrap();
    let mut edit = passports(&store);
    edit.name = "Passports and ID cards".into();
    vault.update_item(&store, &item.summary.id, edit).unwrap();
    let other = vault
        .create_item(
            &store,
            ItemInput {
                name: "Spare keys".into(),
                ..Default::default()
            },
        )
        .unwrap();
    vault.delete_item(&store, &other.summary.id).unwrap();
    drop(vault);

    let vault = store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).unwrap();
    let names: Vec<String> = vault
        .items(&ItemFilter::default())
        .unwrap()
        .into_iter()
        .map(|i| i.name)
        .collect();
    assert_eq!(names, ["Passports and ID cards"]);
    assert_eq!(vault.damaged(), 0);
}

#[test]
fn search_follows_renamed_places() {
    let (_dir, mut store) = sample();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let input = passports(&store);
    vault.create_item(&store, input).unwrap();
    let wardrobe = place_id(&store, "Wardrobe");
    std::thread::sleep(Duration::from_millis(5));
    store
        .update_place(
            &wardrobe,
            PlaceChanges {
                name: Some("Armoire".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(vault.search("armoire").unwrap().len(), 1);
    assert!(vault.search("wardrobe").unwrap().is_empty());
}

#[test]
fn an_item_whose_place_went_is_kept_unplaced() {
    let (_dir, mut store) = sample();
    let safe = store
        .create_place(NewPlace {
            parent_id: Some(place_id(&store, "Wardrobe")),
            kind: PlaceKind::Container,
            name: "Safe".into(),
            position: None,
        })
        .unwrap();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let mut input = passports(&store);
    input.place_id = Some(safe.id.clone());
    let item = vault.create_item(&store, input).unwrap();
    drop(vault);
    // Locked, the library can't tell the safe holds anything.
    store.delete_place(&safe.id).unwrap();

    let vault = store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).unwrap();
    let back = vault.item(&item.summary.id).unwrap();
    assert_eq!(back.summary.place_id, None);
    assert!(back.summary.place_path.is_empty());
}

#[test]
fn a_device_secret_can_open_it_until_turned_off() {
    let (_dir, mut store) = sample();
    let (vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let secret = [7u8; 32];
    store
        .set_vault_device_secret(&vault, Some(&Secret::from_bytes(secret)))
        .unwrap();
    assert!(store.vault_slots().unwrap().contains(&Slot::Device));
    assert!(
        store
            .unlock_vault(Unlock::Device(Secret::from_bytes(secret)))
            .is_ok()
    );
    assert!(
        store
            .unlock_vault(Unlock::Device(Secret::from_bytes([8u8; 32])))
            .is_err()
    );
    store.set_vault_device_secret(&vault, None).unwrap();
    assert!(
        store
            .unlock_vault(Unlock::Device(Secret::from_bytes(secret)))
            .is_err()
    );
}

#[test]
fn a_new_passphrase_or_recovery_key_replaces_the_old() {
    let (_dir, mut store) = sample();
    let (vault, old_recovery) = store.create_vault(PASSPHRASE).unwrap();
    store
        .set_vault_passphrase(&vault, "brass lantern harbour")
        .unwrap();
    let new_recovery = store.renew_vault_recovery_key(&vault).unwrap();
    assert_ne!(new_recovery, old_recovery);
    drop(vault);
    assert!(store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).is_err());
    assert!(
        store
            .unlock_vault(Unlock::Passphrase("brass lantern harbour"))
            .is_ok()
    );
    assert!(
        store
            .unlock_vault(Unlock::RecoveryKey(&old_recovery))
            .is_err()
    );
    assert!(
        store
            .unlock_vault(Unlock::RecoveryKey(&new_recovery))
            .is_ok()
    );
}

#[test]
fn deleting_the_vault_removes_everything() {
    let (dir, mut store) = sample();
    let (mut vault, _) = store.create_vault(PASSPHRASE).unwrap();
    let item = vault
        .create_item(
            &store,
            ItemInput {
                name: "Cash".into(),
                ..Default::default()
            },
        )
        .unwrap();
    let photo = dir.path().join("cash.jpg");
    fs::write(&photo, b"jpeg").unwrap();
    vault
        .add_attachment(&store, &item.summary.id, AttachmentKind::Photo, &photo)
        .unwrap();
    drop(vault);
    store.delete_vault().unwrap();
    assert!(store.vault_slots().unwrap().is_empty());
    assert!(!dir.path().join(VAULT_DIR).exists());
    let (vault, _) = store.create_vault(PASSPHRASE).unwrap();
    assert_eq!(vault.count().unwrap(), 0);
}

#[test]
fn settings_have_defaults_and_limits() {
    let (_dir, mut store) = sample();
    assert_eq!(store.vault_settings().unwrap(), VaultSettings::default());
    let settings = VaultSettings {
        lock_after: 15,
        protect_screen: false,
    };
    store.set_vault_settings(&settings).unwrap();
    assert_eq!(store.vault_settings().unwrap(), settings);
    assert!(
        store
            .set_vault_settings(&VaultSettings {
                lock_after: 0,
                protect_screen: true
            })
            .is_err()
    );
}

#[test]
fn stray_encrypted_files_are_swept_on_unlock() {
    let (dir, mut store) = sample();
    let (vault, _) = store.create_vault(PASSPHRASE).unwrap();
    vault.write_blob("left-behind", b"half a move").unwrap();
    drop(vault);
    store.unlock_vault(Unlock::Passphrase(PASSPHRASE)).unwrap();
    assert!(walk(&dir.path().join(VAULT_DIR)).is_empty());
}
