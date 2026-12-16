//! Backups: copies made into a folder, listed, and put back on this
//! computer or a new one.

use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;

use mathom_core::copies::{
    self, CACHE, Computer, Folder, Keys, REPLACED, Repo, SetUp, Unlock, back_up, finish_restore,
    last_copy, restore,
};
use mathom_core::{AttachmentKind, ItemFilter, ItemInput, Store};
use tempfile::TempDir;

const PASSPHRASE: &str = "correct horse battery";

fn item(store: &mut Store, name: &str) -> String {
    store
        .create_item(ItemInput {
            name: name.into(),
            ..Default::default()
        })
        .unwrap()
        .summary
        .id
}

fn attach(store: &mut Store, item: &str, name: &str, contents: &[u8]) {
    let dir = TempDir::new().unwrap();
    let source = dir.path().join(name);
    fs::write(&source, contents).unwrap();
    store
        .add_attachment(item, AttachmentKind::File, &source)
        .unwrap();
}

fn computer(id: &str) -> Computer {
    Computer {
        id: id.into(),
        name: format!("Computer {id}"),
        app: "0.1.0".into(),
    }
}

/// Makes a copy, as Settings does.
fn copy(
    store: &Store,
    repo: &Repo,
    keys: &Keys,
    who: &Computer,
    cache: &Path,
) -> Option<copies::CopyInfo> {
    let since = last_copy(cache, repo.library());
    let work = TempDir::new().unwrap();
    let snapshot = store
        .snapshot(&work.path().join("snap"), false, since.as_deref())
        .unwrap();
    back_up(
        repo,
        keys,
        snapshot,
        who,
        cache,
        &mut |_| {},
        &AtomicBool::new(false),
    )
    .unwrap()
}

fn files_under(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return found;
    };
    for entry in entries.flatten() {
        if entry.path().is_dir() {
            found.extend(files_under(&entry.path()));
        } else {
            found.push(entry.path().display().to_string());
        }
    }
    found
}

#[test]
fn a_copy_comes_back_on_a_new_computer() {
    let data = TempDir::new().unwrap();
    let backup = TempDir::new().unwrap();
    let mut store = Store::open(data.path()).unwrap();
    let drill = item(&mut store, "Drill");
    attach(&mut store, &drill, "receipt.pdf", b"the drill's receipt");
    let library = store.library_id().unwrap();
    assert_eq!(store.library_id().unwrap(), library, "the id is kept");

    let SetUp {
        repo,
        key,
        recovery,
        ..
    } = Repo::create(backup.path(), &library, PASSPHRASE).unwrap();
    let keys = Keys::new(key);
    let me = computer("0193b2c4-0000-7000-8000-00000000aaaa");
    let cache = data.path().join(copies::CACHE);

    let first = copy(&store, &repo, &keys, &me, &cache).expect("the first copy");
    assert!(first.changes.first);
    assert_eq!((first.counts.items, first.counts.files), (1, 1));
    assert!(
        copy(&store, &repo, &keys, &me, &cache).is_none(),
        "nothing changed"
    );

    // Nothing in the backup can be read without the key.
    for path in files_under(backup.path()) {
        let bytes = fs::read(&path).unwrap();
        assert!(
            !bytes.windows(9).any(|w| w == b"the drill"),
            "{path} holds plain text"
        );
        assert!(
            !bytes.windows(5).any(|w| w == b"Drill"),
            "{path} holds plain text"
        );
    }

    std::thread::sleep(std::time::Duration::from_millis(5));
    let saw = item(&mut store, "Saw");
    attach(&mut store, &saw, "manual.pdf", b"the saw's manual");
    let second = copy(&store, &repo, &keys, &me, &cache).expect("a second copy");
    assert_eq!((second.changes.items, second.changes.files_added), (1, 1));
    assert!(!second.changes.first);

    let listed = copies::copies(&repo, &keys, &me.id).unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].id, second.id, "newest first");
    assert!(listed.iter().all(|c| c.mine));

    // A new computer finds the backup in the folder picked, opens it with
    // the recovery key and brings back the first copy.
    let found = copies::find(backup.path());
    assert_eq!(found.len(), 1);
    // Before it's opened, it shows only when, how many and from where.
    let look = copies::look(&found[0]).unwrap();
    assert_eq!((look.library.as_str(), look.copies), (library.as_str(), 2));
    assert_eq!(look.newest.as_deref(), Some(second.made.as_str()));
    assert_eq!(look.computers, std::slice::from_ref(&me.name));
    let repo = &found[0];
    assert!(repo.unlock(Unlock::Passphrase("not the one")).is_err());
    let keys = Keys::new(repo.unlock(Unlock::Recovery(&recovery)).unwrap());
    let text = copies::key_to_text(keys.key());
    assert_eq!(
        copies::key_from_text(&text).unwrap().bytes(),
        keys.key().bytes()
    );
    let elsewhere = TempDir::new().unwrap();
    let restored = restore(
        repo,
        &keys,
        &first.id,
        elsewhere.path(),
        true,
        &mut |_| {},
        &AtomicBool::new(false),
    )
    .unwrap();
    assert!(restored.new_computer);
    copies::carry_on_from(repo, &keys, &first.id, elsewhere.path()).unwrap();
    assert_eq!(
        finish_restore(elsewhere.path()).unwrap().unwrap().copy,
        first.id
    );
    assert!(
        finish_restore(elsewhere.path()).unwrap().is_none(),
        "only once"
    );

    let back = Store::open(elsewhere.path()).unwrap();
    let items = back.items(&ItemFilter::default()).unwrap();
    assert_eq!(
        items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(),
        ["Drill"]
    );
    assert_eq!(back.library_id().unwrap(), library);
    let receipt = &back.item(&drill).unwrap().files[0];
    assert_eq!(fs::read(&receipt.path).unwrap(), b"the drill's receipt");

    // Its first copy carries on from the one it came from, not from nothing.
    let cache = elsewhere.path().join(CACHE);
    assert_eq!(last_copy(&cache, &library), Some(first.made.clone()));
    let next = copy(&back, repo, &keys, &computer("b"), &cache).expect("made all the same");
    assert!(!next.changes.first);
    assert_eq!(
        (next.changes.files_added, next.changes.files_removed),
        (0, 0)
    );
}

#[test]
fn putting_a_copy_back_keeps_the_library_it_replaced() {
    let data = TempDir::new().unwrap();
    let backup = TempDir::new().unwrap();
    let mut store = Store::open(data.path()).unwrap();
    item(&mut store, "Kettle");
    let library = store.library_id().unwrap();
    let SetUp { repo, key, .. } = Repo::create(backup.path(), &library, PASSPHRASE).unwrap();
    let keys = Keys::new(key);
    let me = computer("0193b2c4-0000-7000-8000-00000000bbbb");
    let cache = data.path().join(copies::CACHE);
    let kettle_only = copy(&store, &repo, &keys, &me, &cache).unwrap();
    item(&mut store, "Toaster");
    drop(store);

    restore(
        &repo,
        &keys,
        &kettle_only.id,
        data.path(),
        false,
        &mut |_| {},
        &AtomicBool::new(false),
    )
    .unwrap();
    finish_restore(data.path()).unwrap().unwrap();
    let store = Store::open(data.path()).unwrap();
    let names: Vec<String> = store
        .items(&ItemFilter::default())
        .unwrap()
        .into_iter()
        .map(|i| i.name)
        .collect();
    assert_eq!(names, ["Kettle"]);
    let before = Store::open(data.path().join(REPLACED)).unwrap();
    assert_eq!(before.items(&ItemFilter::default()).unwrap().len(), 2);
}

#[test]
fn a_restore_cut_short_is_thrown_away() {
    let data = TempDir::new().unwrap();
    let mut store = Store::open(data.path()).unwrap();
    item(&mut store, "Lamp");
    drop(store);
    // A copy half written: no note that it's ready.
    fs::create_dir_all(data.path().join(copies::RESTORING).join("files")).unwrap();
    fs::write(
        data.path().join(copies::RESTORING).join("mathom.db"),
        b"half",
    )
    .unwrap();
    assert!(finish_restore(data.path()).unwrap().is_none());
    assert!(!data.path().join(copies::RESTORING).exists());
    let store = Store::open(data.path()).unwrap();
    assert_eq!(store.items(&ItemFilter::default()).unwrap().len(), 1);
}

#[test]
fn a_second_set_up_in_the_same_folder_carries_on() {
    let backup = TempDir::new().unwrap();
    let first = Repo::create(backup.path(), "lib", PASSPHRASE).unwrap();
    let again = Repo::create(backup.path(), "lib", PASSPHRASE).unwrap();
    assert!(!first.carried_on && again.carried_on);
    assert_eq!(first.key.bytes(), again.key.bytes());
    assert!(Repo::create(backup.path(), "lib", "some other words").is_err());
    let folder = Folder::for_library(backup.path(), "lib");
    assert!(folder.dir().join(copies::CONFIG).is_file());
}
