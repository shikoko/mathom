//! Copies of the library made just before its database is updated to a newer
//! version, so an update that goes wrong can be undone by putting the copy
//! back.
//!
//! Only the database is copied: an update doesn't touch photos and files.
//! The newest few copies are kept. Moving an item into the vault deletes them
//! all, since they'd still hold it unencrypted.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::Connection;

use crate::{Error, Result};

/// The folder, in the data folder, that holds the copies.
pub const BACKUPS_DIR: &str = "backups";

/// How many copies are kept.
const KEEP: usize = 3;

/// A copy still being written, or left behind by one that was cut short.
const PARTIAL: &str = ".partial";

/// Copies the library open on `conn` into the backups folder, before it's
/// updated from database version `from`. Returns where the copy went. If it
/// can't be made, the library mustn't be updated.
pub(crate) fn before_update(conn: &Connection, data_dir: &Path, from: usize) -> Result<PathBuf> {
    let made = (|| -> Result<PathBuf> {
        let dir = data_dir.join(BACKUPS_DIR);
        fs::create_dir_all(&dir)?;
        // Named so they sort oldest first.
        let stamp = Utc::now().format("%Y%m%dT%H%M%S%.3fZ");
        let path = dir.join(format!("mathom-{stamp}-v{from}.db"));
        let partial = dir.join(format!("mathom-{stamp}-v{from}.db{PARTIAL}"));
        // VACUUM INTO writes a whole, consistent copy, including what's still
        // in the write-ahead log, without the free pages.
        let written = conn.execute("VACUUM INTO ?1", [partial.to_string_lossy()]);
        if let Err(error) = written {
            let _ = fs::remove_file(&partial);
            return Err(error.into());
        }
        fs::rename(&partial, &path)?;
        prune(&dir, KEEP)?;
        Ok(path)
    })();
    made.map_err(|error| {
        Error::invalid(format!(
            "MATHOM couldn't save a copy of your library before updating it, so it \
             left it as it was. {error}"
        ))
    })
}

/// Deletes every copy.
pub(crate) fn forget(data_dir: &Path) -> Result<()> {
    let dir = data_dir.join(BACKUPS_DIR);
    if dir.is_dir() {
        prune(&dir, 0)?;
    }
    Ok(())
}

/// Keeps the newest `keep` copies and deletes the rest, and anything left
/// half-written.
fn prune(dir: &Path, keep: usize) -> Result<()> {
    let mut copies = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !name.starts_with("mathom-") {
            continue;
        }
        if name.ends_with(PARTIAL) {
            fs::remove_file(&path)?;
        } else if name.ends_with(".db") {
            copies.push(path);
        }
    }
    copies.sort();
    let extra = copies.len().saturating_sub(keep);
    for path in &copies[..extra] {
        fs::remove_file(path)?;
    }
    Ok(())
}
