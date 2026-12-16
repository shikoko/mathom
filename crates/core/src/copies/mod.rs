//! Backups: whole copies of the library, sealed with a key only its owner
//! has, kept in a folder a cloud drive keeps in step or on a USB disk.
//!
//! The backup folder holds `mathom-backup.json` (how to unlock it), `data/`
//! (each photo, file and database sealed once, named by a keyed hash of its
//! contents, so a file that's in ten copies is stored once), `copies/` (one
//! sealed list per copy) and `computers/` (the names of the computers that
//! back up there). Nothing in it can be read, or even told apart by its
//! contents, without the backup key.

mod blobs;
mod cache;
mod keep;
mod make;
mod manifest;
mod place;
mod prune;
mod repo;
mod restore;

pub use blobs::Keys;
pub use cache::{CACHE, forget_cache, last_copy};
pub use keep::Kept;
pub use make::{Computer, Progress, Snapshot, back_up};
pub use manifest::{Changes, CopyInfo, Counts};
pub use place::{Folder, ROOT};
pub use prune::{Found, Writer, copies, look, set_writer, writer};
pub use repo::{CONFIG, Repo, SetUp, Unlock, find};
pub use restore::{REPLACED, RESTORING, Restored, carry_on_from, finish_restore, restore};

use rusqlite::OptionalExtension;

use crate::crypto::{KEY_LEN, Secret};
use crate::store::new_id;
use crate::{Result, Store};

/// The backup key as text, to keep in the system's store for secrets.
pub fn key_to_text(key: &Secret) -> String {
    blobs::hex(key.bytes())
}

/// The backup key back from its text.
pub fn key_from_text(text: &str) -> Option<Secret> {
    let bytes: [u8; KEY_LEN] = blobs::unhex(text.trim())?.try_into().ok()?;
    Some(Secret::from_bytes(bytes))
}

/// A new id for a computer that backs up.
pub fn new_computer_id() -> String {
    new_id()
}

impl Store {
    /// The library's own id, made the first time it's asked for. A backup
    /// holds one library, and a library restored on a new computer keeps
    /// its id, so it goes on backing up to the same place.
    pub fn library_id(&self) -> Result<String> {
        let found: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'library_id'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(id) = found {
            return Ok(id);
        }
        let id = new_id();
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('library_id', ?1)",
            [&id],
        )?;
        Ok(id)
    }
}
