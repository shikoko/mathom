//! The vault: items kept apart from the library, encrypted on disk, and only
//! readable after unlocking.
//!
//! While it's locked, the vault is a table of sealed records and a folder of
//! encrypted files. Nothing else in the library says what's inside, so search,
//! the home screen, AI apps and the assistant can't see any of it.
//!
//! Unlocking decrypts every record into a private in-memory database with the
//! library's own schema, which attaches the library for its places. The usual
//! queries (lists, search, the house's counts) then run on it unchanged. Each
//! change is sealed and written back straight away. Locking drops the copy and
//! wipes the key.

mod crypto;

use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub use crypto::Secret;
use crypto::{Cost, recovery};

use crate::items::{
    CleanItem, Source, guess_label, insert_item, remove_dir, stored_name, validate, write_fields,
    write_tags,
};
use crate::model::{
    Attachment, AttachmentKind, Item, ItemField, ItemFilter, ItemInput, ItemSummary, Place,
};
use crate::store::{DB_FILE, FILES_DIR, PlaceIndex, new_id, now};
use crate::{Error, Result, Store, db, search};

/// Where encrypted photos and files live, inside the data folder.
const VAULT_DIR: &str = "vault";
/// What the path of a photo or file in the vault starts with. They aren't on
/// disk as they are, so the desktop shell serves them decrypted by id.
pub const VAULT_PATH: &str = "vault:";
const RECORD_VERSION: u32 = 1;
const MIN_PASSPHRASE: usize = 8;

/// A way to open the vault. Each holds its own wrapped copy of the key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Slot {
    Passphrase,
    Recovery,
    /// A secret only this computer can produce, like a Windows Hello signature.
    Device,
}

impl Slot {
    fn as_str(self) -> &'static str {
        match self {
            Slot::Passphrase => "passphrase",
            Slot::Recovery => "recovery",
            Slot::Device => "device",
        }
    }

    fn parse(value: &str) -> Option<Slot> {
        match value {
            "passphrase" => Some(Slot::Passphrase),
            "recovery" => Some(Slot::Recovery),
            "device" => Some(Slot::Device),
            _ => None,
        }
    }
}

pub enum Unlock<'a> {
    Passphrase(&'a str),
    RecoveryKey(&'a str),
    Device(Secret),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSettings {
    /// Minutes without using the vault before it locks itself.
    pub lock_after: u32,
    /// Keeps the window out of screenshots and screen sharing while the vault
    /// is open, where the system allows it.
    pub protect_screen: bool,
}

impl Default for VaultSettings {
    fn default() -> Self {
        VaultSettings {
            lock_after: 5,
            protect_screen: true,
        }
    }
}

/// What's sealed for each item. Photos and files are listed here and their
/// bytes sealed separately, each under its own id.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    v: u32,
    name: String,
    place_id: Option<String>,
    price_cents: Option<i64>,
    currency: Option<String>,
    purchased_on: Option<String>,
    purchased_from: Option<String>,
    serial: Option<String>,
    warranty_until: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    fields: Vec<ItemField>,
    /// Photos, then files, each in their order.
    #[serde(default)]
    files: Vec<RecordFile>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordFile {
    id: String,
    kind: AttachmentKind,
    label: Option<String>,
    file_name: String,
    mime: Option<String>,
    size: i64,
    created_at: String,
}

/// An unlocked vault. Dropping it locks it again.
pub struct Vault {
    key: Secret,
    cache: Store,
    dir: PathBuf,
    /// How places looked when the search index was last built.
    places_seen: String,
    /// Records that couldn't be decrypted.
    damaged: usize,
}

/// Ids in the vault are random, unlike the library's time-ordered ones, so
/// they don't give away when something was added.
fn new_vault_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Typed-in keys cost less to make in tests, which make many.
fn cost() -> Cost {
    if cfg!(test) {
        Cost {
            memory: 256,
            passes: 1,
            lanes: 1,
        }
    } else {
        Cost::DEFAULT
    }
}

fn check_passphrase(passphrase: &str) -> Result<()> {
    let length = passphrase.chars().count();
    if length < MIN_PASSPHRASE {
        return Err(Error::invalid(format!(
            "Use at least {MIN_PASSPHRASE} characters. A few words work well."
        )));
    }
    if length > 1000 {
        return Err(Error::invalid("That passphrase is too long."));
    }
    Ok(())
}

fn not_set_up() -> Error {
    Error::invalid("There's no vault yet.")
}

fn put_slot(
    conn: &Connection,
    slot: Slot,
    salt: Option<&[u8]>,
    cost: Option<Cost>,
    wrapped: &[u8],
) -> Result<()> {
    conn.execute(
        "INSERT INTO vault_keys (slot, salt, cost, wrapped, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (slot) DO UPDATE SET salt = excluded.salt, cost = excluded.cost,
             wrapped = excluded.wrapped, created_at = excluded.created_at",
        params![slot.as_str(), salt, cost.map(Cost::to_text), wrapped, now()],
    )?;
    Ok(())
}

/// Wraps the key under something typed in (or a recovery key's bytes).
fn put_typed_slot(conn: &Connection, slot: Slot, key: &Secret, input: &[u8]) -> Result<()> {
    let salt = crypto::new_salt()?;
    let cost = cost();
    let kek = crypto::derive(input, &salt, cost)?;
    let wrapped = crypto::wrap(&kek, key, slot.as_str())?;
    put_slot(conn, slot, Some(&salt), Some(cost), &wrapped)
}

type SlotRow = (Option<Vec<u8>>, Option<String>, Vec<u8>);

impl Store {
    /// The ways the vault can be opened. Empty when there's no vault.
    pub fn vault_slots(&self) -> Result<Vec<Slot>> {
        let mut stmt = self
            .conn
            .prepare("SELECT slot FROM vault_keys ORDER BY slot")?;
        let slots = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(slots.iter().filter_map(|s| Slot::parse(s)).collect())
    }

    /// Makes a new, empty vault opened by `passphrase`, and opens it. Returns
    /// the recovery key, which is shown once and never stored.
    pub fn create_vault(&mut self, passphrase: &str) -> Result<(Vault, String)> {
        if !self.vault_slots()?.is_empty() {
            return Err(Error::invalid("This library already has a vault."));
        }
        check_passphrase(passphrase)?;
        let key = Secret::random()?;
        let recovery = recovery::generate()?;
        let tx = self.conn.transaction()?;
        put_typed_slot(&tx, Slot::Passphrase, &key, passphrase.as_bytes())?;
        put_typed_slot(&tx, Slot::Recovery, &key, recovery.as_ref())?;
        tx.commit()?;
        let vault = self.open_vault(key)?;
        Ok((vault, recovery::format(&recovery)))
    }

    pub fn unlock_vault(&self, how: Unlock<'_>) -> Result<Vault> {
        let key = match how {
            Unlock::Passphrase(passphrase) => self
                .unwrap_typed(Slot::Passphrase, passphrase.as_bytes())?
                .ok_or_else(|| Error::invalid("That passphrase doesn't open the vault."))?,
            Unlock::RecoveryKey(text) => {
                let bytes = recovery::parse(text).ok_or_else(|| {
                    Error::invalid(
                        "That isn't a recovery key. It's 32 letters and digits in groups of four.",
                    )
                })?;
                self.unwrap_typed(Slot::Recovery, bytes.as_ref())?
                    .ok_or_else(|| Error::invalid("That recovery key doesn't open the vault."))?
            }
            Unlock::Device(secret) => {
                let (_, _, wrapped) = self.slot(Slot::Device)?.ok_or_else(|| {
                    Error::invalid("This computer isn't set up to open the vault.")
                })?;
                crypto::unwrap(&secret, &wrapped, Slot::Device.as_str()).ok_or_else(|| {
                    Error::invalid(
                        "This computer can't open the vault any more. Use your passphrase.",
                    )
                })?
            }
        };
        self.open_vault(key)
    }

    pub fn set_vault_passphrase(&mut self, vault: &Vault, passphrase: &str) -> Result<()> {
        check_passphrase(passphrase)?;
        put_typed_slot(
            &self.conn,
            Slot::Passphrase,
            &vault.key,
            passphrase.as_bytes(),
        )
    }

    /// Replaces the recovery key. The old one stops working.
    pub fn renew_vault_recovery_key(&mut self, vault: &Vault) -> Result<String> {
        let recovery = recovery::generate()?;
        put_typed_slot(&self.conn, Slot::Recovery, &vault.key, recovery.as_ref())?;
        Ok(recovery::format(&recovery))
    }

    /// Lets a device secret open the vault, or with `None` stops it.
    pub fn set_vault_device_secret(
        &mut self,
        vault: &Vault,
        secret: Option<&Secret>,
    ) -> Result<()> {
        match secret {
            Some(secret) => {
                let wrapped = crypto::wrap(secret, &vault.key, Slot::Device.as_str())?;
                put_slot(&self.conn, Slot::Device, None, None, &wrapped)
            }
            None => {
                self.conn
                    .execute("DELETE FROM vault_keys WHERE slot = 'device'", [])?;
                Ok(())
            }
        }
    }

    /// Deletes the vault and everything in it, for when every way in is lost.
    pub fn delete_vault(&mut self) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM vault_items", [])?;
        tx.execute("DELETE FROM vault_keys", [])?;
        tx.commit()?;
        remove_dir(&self.data_dir().join(VAULT_DIR))
    }

    pub fn vault_settings(&self) -> Result<VaultSettings> {
        let mut settings = VaultSettings::default();
        let mut stmt = self.conn.prepare(
            "SELECT key, value FROM settings WHERE key IN ('vault_lock_after', 'vault_protect_screen')",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for (key, value) in rows {
            match key.as_str() {
                "vault_lock_after" => {
                    if let Ok(minutes) = value.parse() {
                        settings.lock_after = minutes;
                    }
                }
                _ => settings.protect_screen = value != "off",
            }
        }
        Ok(settings)
    }

    pub fn set_vault_settings(&mut self, settings: &VaultSettings) -> Result<()> {
        if !(1..=60).contains(&settings.lock_after) {
            return Err(Error::invalid(
                "The vault locks itself after 1 to 60 minutes.",
            ));
        }
        let tx = self.conn.transaction()?;
        for (key, value) in [
            ("vault_lock_after", settings.lock_after.to_string()),
            (
                "vault_protect_screen",
                if settings.protect_screen { "on" } else { "off" }.to_string(),
            ),
        ] {
            tx.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Moves an item, with its photos and files, from the library into the
    /// vault. Returns its id in the vault.
    pub fn move_into_vault(&mut self, vault: &mut Vault, item_id: &str) -> Result<String> {
        let item = self.item(item_id)?;
        let id = new_vault_id();
        let mut written: Vec<PathBuf> = Vec::new();
        let result = (|| -> Result<Record> {
            let mut files = Vec::new();
            for attachment in item.photos.iter().chain(&item.files) {
                let file_id = new_vault_id();
                let plain = Zeroizing::new(fs::read(&attachment.path)?);
                written.push(vault.write_blob(&file_id, &plain)?);
                files.push(RecordFile {
                    id: file_id,
                    kind: attachment.kind,
                    label: attachment.label.clone(),
                    file_name: attachment.file_name.clone(),
                    mime: attachment.mime.clone(),
                    size: attachment.size,
                    created_at: attachment.created_at.clone(),
                });
            }
            let record = Record::of(&item, files, now());
            let sealed = vault.seal_record(&id, &record)?;
            let tx = self.conn.transaction()?;
            tx.execute(
                "INSERT INTO vault_items (id, sealed) VALUES (?1, ?2)",
                params![id, sealed],
            )?;
            tx.execute("DELETE FROM items WHERE id = ?1", [item_id])?;
            tx.execute("DELETE FROM item_search WHERE item_id = ?1", [item_id])?;
            tx.commit()?;
            Ok(record)
        })();
        let record = match result {
            Ok(record) => record,
            Err(error) => {
                for path in written {
                    let _ = fs::remove_file(path);
                }
                return Err(error);
            }
        };
        self.scrub();
        remove_dir(&self.files_dir().join(item_id))?;
        // Copies made before updates still hold it unencrypted.
        crate::backup::forget(self.data_dir())?;
        let index = vault.cache.place_index()?;
        put_record(&vault.cache.conn, &index, &id, &record)?;
        Ok(id)
    }

    /// Moves an item out of the vault, back into the library. Returns its id
    /// in the library.
    pub fn move_out_of_vault(&mut self, vault: &mut Vault, id: &str) -> Result<String> {
        let record = vault.record(id)?;
        let index = self.place_index()?;
        let item = CleanItem {
            name: record.name.clone(),
            place_id: record.place_id.clone().filter(|p| index.get(p).is_some()),
            price_cents: record.price_cents,
            currency: record.currency.clone(),
            purchased_on: record.purchased_on.clone(),
            purchased_from: record.purchased_from.clone(),
            serial: record.serial.clone(),
            warranty_until: record.warranty_until.clone(),
            notes: record.notes.clone(),
            tags: record.tags.clone(),
            fields: record.fields.clone(),
        };
        let item_id = new_id();
        let dir = self.files_dir().join(&item_id);
        let result = (|| -> Result<()> {
            let mut rows = Vec::new();
            let mut positions = [0i64; 2];
            for file in &record.files {
                let plain = vault.read_blob(&file.id)?;
                let attachment = new_id();
                let stored = stored_name(&attachment, Path::new(&file.file_name));
                fs::create_dir_all(&dir)?;
                fs::write(dir.join(&stored), plain.as_slice())?;
                let slot = usize::from(file.kind == AttachmentKind::File);
                rows.push((
                    attachment,
                    file,
                    format!("{FILES_DIR}/{item_id}/{stored}"),
                    positions[slot],
                ));
                positions[slot] += 1;
            }
            let tx = self.conn.transaction()?;
            insert_item(&tx, &index, &item, &item_id, &record.created_at)?;
            tx.execute(
                "UPDATE items SET updated_at = ?2 WHERE id = ?1",
                params![item_id, now()],
            )?;
            for (attachment, file, path, position) in rows {
                tx.execute(
                    "INSERT INTO attachments (id, item_id, kind, label, file_name, path, mime, size,
                        position, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        attachment,
                        item_id,
                        file.kind.as_str(),
                        file.label,
                        file.file_name,
                        path,
                        file.mime,
                        file.size,
                        position,
                        file.created_at
                    ],
                )?;
            }
            tx.execute("DELETE FROM vault_items WHERE id = ?1", [id])?;
            tx.commit()?;
            Ok(())
        })();
        if let Err(error) = result {
            let _ = fs::remove_dir_all(&dir);
            return Err(error);
        }
        vault.forget(id)?;
        for file in &record.files {
            vault.remove_blob(&file.id);
        }
        Ok(item_id)
    }

    fn slot(&self, slot: Slot) -> Result<Option<SlotRow>> {
        Ok(self
            .conn
            .query_row(
                "SELECT salt, cost, wrapped FROM vault_keys WHERE slot = ?1",
                [slot.as_str()],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?)
    }

    /// The vault's key, if `input` is right. An error if there's no vault.
    fn unwrap_typed(&self, slot: Slot, input: &[u8]) -> Result<Option<Secret>> {
        let (salt, cost, wrapped) = self.slot(slot)?.ok_or_else(not_set_up)?;
        let cost = cost
            .as_deref()
            .and_then(Cost::parse)
            .ok_or_else(|| Error::invalid("The vault's key settings are broken."))?;
        let kek = crypto::derive(input, salt.as_deref().unwrap_or_default(), cost)?;
        Ok(crypto::unwrap(&kek, &wrapped, slot.as_str()))
    }

    fn open_vault(&self, key: Secret) -> Result<Vault> {
        let mut conn = Connection::open_in_memory()?;
        db::migrate(&mut conn)?;
        // The copy holds items only. Places and settings are the library's,
        // read live from it, so their tables here make way for the attached
        // ones. Its items point at places in another database, so foreign
        // keys stay off.
        conn.pragma_update(None, "foreign_keys", "OFF")?;
        conn.execute_batch("DROP TABLE places; DROP TABLE settings;")?;
        conn.execute(
            "ATTACH DATABASE ?1 AS lib",
            [self.data_dir().join(DB_FILE).to_string_lossy()],
        )?;
        conn.busy_timeout(Duration::from_secs(5))?;
        let mut vault = Vault {
            key,
            cache: Store::from_parts(conn, self.data_dir().to_path_buf()),
            dir: self.data_dir().join(VAULT_DIR),
            places_seen: String::new(),
            damaged: 0,
        };
        vault.load(self)?;
        Ok(vault)
    }

    /// Clears what deleting left behind: merges the search index so removed
    /// words are gone, and empties the write-ahead log.
    fn scrub(&self) {
        let _ = self.conn.execute(
            "INSERT INTO item_search (item_search) VALUES ('optimize')",
            [],
        );
        let _ = self
            .conn
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
    }
}

impl Record {
    fn of(item: &Item, files: Vec<RecordFile>, updated_at: String) -> Record {
        let summary = &item.summary;
        Record {
            v: RECORD_VERSION,
            name: summary.name.clone(),
            place_id: summary.place_id.clone(),
            price_cents: summary.price_cents,
            currency: summary.currency.clone(),
            purchased_on: summary.purchased_on.clone(),
            purchased_from: item.purchased_from.clone(),
            serial: item.serial.clone(),
            warranty_until: summary.warranty_until.clone(),
            notes: item.notes.clone(),
            tags: summary.tags.clone(),
            fields: item.fields.clone(),
            files,
            created_at: summary.created_at.clone(),
            updated_at,
        }
    }
}

/// Writes a decrypted record into the in-memory copy.
fn put_record(conn: &Connection, index: &PlaceIndex, id: &str, record: &Record) -> Result<()> {
    // A place deleted while the vault was locked leaves the item unplaced.
    let place_id = record
        .place_id
        .as_deref()
        .filter(|p| index.get(p).is_some());
    conn.execute(
        "INSERT INTO items (id, name, place_id, price_cents, currency, purchased_on, purchased_from,
                            serial, warranty_until, notes, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            id,
            record.name,
            place_id,
            record.price_cents,
            record.currency,
            record.purchased_on,
            record.purchased_from,
            record.serial,
            record.warranty_until,
            record.notes,
            record.created_at,
            record.updated_at
        ],
    )?;
    write_tags(conn, id, &record.tags)?;
    write_fields(conn, id, &record.fields)?;
    let mut positions = [0i64; 2];
    for file in &record.files {
        let slot = usize::from(file.kind == AttachmentKind::File);
        conn.execute(
            "INSERT INTO attachments (id, item_id, kind, label, file_name, path, mime, size,
                position, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                file.id,
                id,
                file.kind.as_str(),
                file.label,
                file.file_name,
                format!("{VAULT_PATH}{}", file.id),
                file.mime,
                file.size,
                positions[slot],
                file.created_at
            ],
        )?;
        positions[slot] += 1;
    }
    search::reindex_item(conn, index, id)
}

/// Changes when a place is added, removed, renamed or moved.
fn places_stamp(conn: &Connection) -> Result<String> {
    Ok(conn.query_row(
        "SELECT count(*) || '/' || coalesce(max(updated_at), '') FROM places",
        [],
        |row| row.get(0),
    )?)
}

impl Vault {
    pub fn count(&self) -> Result<i64> {
        Ok(self
            .cache
            .conn
            .query_row("SELECT count(*) FROM items", [], |r| r.get(0))?)
    }

    /// Records that couldn't be decrypted when it was unlocked.
    pub fn damaged(&self) -> usize {
        self.damaged
    }

    pub fn items(&self, filter: &ItemFilter) -> Result<Vec<ItemSummary>> {
        self.cache.items(filter)
    }

    pub fn item(&self, id: &str) -> Result<Item> {
        self.cache.item(id)
    }

    /// Every place, with how many vault items each holds.
    pub fn places(&self) -> Result<Vec<Place>> {
        self.cache.places()
    }

    pub fn search(&mut self, query: &str) -> Result<Vec<ItemSummary>> {
        self.refresh_places()?;
        Ok(self.cache.search(query)?.items)
    }

    pub fn create_item(&mut self, lib: &Store, input: ItemInput) -> Result<Item> {
        let index = self.cache.place_index()?;
        let item = validate(input, &index)?;
        let id = new_vault_id();
        insert_item(&self.cache.conn, &index, &item, &id, &now())?;
        self.save_or_reload(lib, &id)?;
        self.cache.item(&id)
    }

    pub fn update_item(&mut self, lib: &Store, id: &str, input: ItemInput) -> Result<Item> {
        self.cache.update_item(id, input)?;
        self.save_or_reload(lib, id)?;
        self.cache.item(id)
    }

    pub fn delete_item(&mut self, lib: &Store, id: &str) -> Result<()> {
        let item = self.cache.item(id)?;
        lib.conn
            .execute("DELETE FROM vault_items WHERE id = ?1", [id])?;
        self.forget(id)?;
        for attachment in item.photos.iter().chain(&item.files) {
            self.remove_blob(&attachment.id);
        }
        Ok(())
    }

    /// Encrypts a photo or file into the vault and attaches it to an item.
    /// The original stays where it was.
    pub fn add_attachment(
        &mut self,
        lib: &Store,
        item_id: &str,
        kind: AttachmentKind,
        source: &Path,
    ) -> Result<Attachment> {
        self.cache.item(item_id)?;
        let Source {
            file_name,
            size,
            mime,
        } = Source::check(kind, source)?;
        let id = new_vault_id();
        let plain = Zeroizing::new(fs::read(source)?);
        let blob = self.write_blob(&id, &plain)?;
        let label = match kind {
            AttachmentKind::File => guess_label(&file_name),
            AttachmentKind::Photo => None,
        };
        let inserted = self.cache.conn.execute(
            "INSERT INTO attachments (id, item_id, kind, label, file_name, path, mime, size, position, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                     (SELECT coalesce(max(position) + 1, 0) FROM attachments WHERE item_id = ?2 AND kind = ?3),
                     ?9)",
            params![
                id,
                item_id,
                kind.as_str(),
                label,
                file_name,
                format!("{VAULT_PATH}{id}"),
                mime,
                size,
                now()
            ],
        );
        if let Err(error) = inserted {
            let _ = fs::remove_file(blob);
            return Err(error.into());
        }
        self.cache.touch_item(item_id)?;
        if let Err(error) = self.save_or_reload(lib, item_id) {
            let _ = fs::remove_file(blob);
            return Err(error);
        }
        self.cache.attachment(&id)
    }

    /// Returns the item's id.
    pub fn remove_attachment(&mut self, lib: &Store, id: &str) -> Result<String> {
        let attachment = self.cache.attachment(id)?;
        self.cache
            .conn
            .execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        self.cache.touch_item(&attachment.item_id)?;
        self.save_or_reload(lib, &attachment.item_id)?;
        self.remove_blob(id);
        Ok(attachment.item_id)
    }

    pub fn attachment(&self, id: &str) -> Result<Attachment> {
        self.cache.attachment(id)
    }

    /// A photo or file, decrypted, with what it is.
    pub fn read_file(&self, id: &str) -> Result<(Attachment, Zeroizing<Vec<u8>>)> {
        let attachment = self.cache.attachment(id)?;
        let plain = self.read_blob(id)?;
        Ok((attachment, plain))
    }

    fn blob(&self, id: &str) -> PathBuf {
        self.dir.join(id)
    }

    fn write_blob(&self, id: &str, plain: &[u8]) -> Result<PathBuf> {
        let sealed = crypto::seal(&self.key, plain, id.as_bytes())?;
        fs::create_dir_all(&self.dir)?;
        let path = self.blob(id);
        fs::write(&path, sealed)?;
        Ok(path)
    }

    fn read_blob(&self, id: &str) -> Result<Zeroizing<Vec<u8>>> {
        let sealed = fs::read(self.blob(id)).map_err(|error| match error.kind() {
            ErrorKind::NotFound => Error::invalid("This file is missing from the vault."),
            _ => error.into(),
        })?;
        crypto::open(&self.key, &sealed, id.as_bytes())
            .ok_or_else(|| Error::invalid("This file in the vault is damaged."))
    }

    fn remove_blob(&self, id: &str) {
        let _ = fs::remove_file(self.blob(id));
    }

    fn seal_record(&self, id: &str, record: &Record) -> Result<Vec<u8>> {
        let json = Zeroizing::new(serde_json::to_vec(record)?);
        crypto::seal(&self.key, &json, id.as_bytes())
    }

    fn open_record(&self, id: &str, sealed: &[u8]) -> Option<Record> {
        let json = crypto::open(&self.key, sealed, id.as_bytes())?;
        serde_json::from_slice(&json).ok()
    }

    /// The item as it's sealed, from the in-memory copy.
    fn record(&self, id: &str) -> Result<Record> {
        let item = self.cache.item(id)?;
        let files = item
            .photos
            .iter()
            .chain(&item.files)
            .map(|a| RecordFile {
                id: a.id.clone(),
                kind: a.kind,
                label: a.label.clone(),
                file_name: a.file_name.clone(),
                mime: a.mime.clone(),
                size: a.size,
                created_at: a.created_at.clone(),
            })
            .collect();
        Ok(Record::of(&item, files, item.updated_at.clone()))
    }

    /// Seals an item from the in-memory copy and writes it to the library.
    /// If that fails, the copy is rebuilt from what's on disk, so the two
    /// never disagree.
    fn save_or_reload(&mut self, lib: &Store, id: &str) -> Result<()> {
        let saved = self.record(id).and_then(|record| {
            let sealed = self.seal_record(id, &record)?;
            lib.conn.execute(
                "INSERT INTO vault_items (id, sealed) VALUES (?1, ?2)
                 ON CONFLICT (id) DO UPDATE SET sealed = excluded.sealed",
                params![id, sealed],
            )?;
            Ok(())
        });
        if saved.is_err() {
            let _ = self.reload(lib);
        }
        saved
    }

    /// Drops an item from the in-memory copy. Foreign keys are off there, so
    /// nothing cascades by itself.
    fn forget(&self, id: &str) -> Result<()> {
        for table in ["item_tags", "item_fields", "attachments"] {
            self.cache
                .conn
                .execute(&format!("DELETE FROM {table} WHERE item_id = ?1"), [id])?;
        }
        self.cache
            .conn
            .execute("DELETE FROM item_search WHERE item_id = ?1", [id])?;
        self.cache
            .conn
            .execute("DELETE FROM items WHERE id = ?1", [id])?;
        Ok(())
    }

    fn reload(&mut self, lib: &Store) -> Result<()> {
        self.cache.conn.execute_batch(
            "DELETE FROM item_tags; DELETE FROM item_fields; DELETE FROM attachments;
             DELETE FROM item_search; DELETE FROM items;",
        )?;
        self.load(lib)
    }

    /// Decrypts every record into the in-memory copy, and clears away
    /// encrypted files no record mentions (left by an interrupted change).
    fn load(&mut self, lib: &Store) -> Result<()> {
        let rows: Vec<(String, Vec<u8>)> = {
            let mut stmt = lib.conn.prepare("SELECT id, sealed FROM vault_items")?;
            stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?
        };
        let mut damaged = 0;
        let records: Vec<(String, Record)> = rows
            .into_iter()
            .filter_map(|(id, sealed)| match self.open_record(&id, &sealed) {
                Some(record) => Some((id, record)),
                None => {
                    damaged += 1;
                    None
                }
            })
            .collect();
        let index = self.cache.place_index()?;
        let used: HashSet<String> = records
            .iter()
            .flat_map(|(_, record)| record.files.iter().map(|f| f.id.clone()))
            .collect();
        let tx = self.cache.conn.transaction()?;
        for (id, record) in &records {
            put_record(&tx, &index, id, record)?;
        }
        tx.commit()?;
        self.damaged = damaged;
        self.places_seen = places_stamp(&self.cache.conn)?;
        if damaged == 0 {
            self.sweep(&used);
        }
        Ok(())
    }

    fn sweep(&self, used: &HashSet<String>) {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !used.contains(&name) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    /// Rebuilds the search index's place names after places changed.
    fn refresh_places(&mut self) -> Result<()> {
        let stamp = places_stamp(&self.cache.conn)?;
        if stamp == self.places_seen {
            return Ok(());
        }
        let index = self.cache.place_index()?;
        let ids: Vec<String> = {
            let mut stmt = self.cache.conn.prepare("SELECT id FROM items")?;
            stmt.query_map([], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?
        };
        for id in ids {
            search::reindex_item(&self.cache.conn, &index, &id)?;
        }
        self.places_seen = stamp;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
