//! A copy: the list of what was in the library when it was made, sealed. It
//! names the database and every photo and file by their contents' names in
//! the backup, so a copy is small however big the library is.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::blobs::{Keys, hex, unhex};
use super::keep::Kept;
use super::place::Folder;
use crate::{Error, Result, crypto};

pub const COPIES: &str = "copies";
const FORMAT: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Manifest {
    pub format: u32,
    pub library: String,
    pub made: String,
    pub computer: String,
    pub computer_name: String,
    pub app: String,
    /// The library's schema version, so a newer MATHOM's copy isn't opened by an older one.
    pub schema: usize,
    pub db: Stored,
    pub files: Vec<Stored>,
    pub counts: Counts,
    pub changes: Changes,
}

/// One file in a copy: where it goes in the data folder, and its contents.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct Stored {
    pub path: String,
    pub name: String,
    pub size: u64,
}

/// What was in the library.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "CopyCounts")]
pub struct Counts {
    pub items: u32,
    pub renewals: u32,
    pub files: u32,
}

/// What changed since the copy before.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "CopyChanges")]
pub struct Changes {
    /// Items added or changed.
    pub items: u32,
    pub files_added: u32,
    pub files_removed: u32,
    /// The first copy has nothing to compare with.
    pub first: bool,
}

/// A copy as Settings lists it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Copy")]
pub struct CopyInfo {
    pub id: String,
    pub made: String,
    pub computer: String,
    /// Made by this computer.
    pub mine: bool,
    pub counts: Counts,
    pub changes: Changes,
    /// Every file's size added up, the database included.
    #[ts(type = "number")]
    pub bytes: u64,
    /// Why it's still kept.
    pub kept: Option<Kept>,
}

impl Manifest {
    pub fn new_format() -> u32 {
        FORMAT
    }

    pub fn info(&self, id: &str, me: &str, kept: Option<Kept>) -> CopyInfo {
        CopyInfo {
            id: id.to_string(),
            made: self.made.clone(),
            computer: self.computer_name.clone(),
            mine: self.computer == me,
            counts: self.counts.clone(),
            changes: self.changes.clone(),
            bytes: self.db.size + self.files.iter().map(|f| f.size).sum::<u64>(),
            kept,
        }
    }
}

fn label(id: &str) -> String {
    format!("mathom backup copy/{id}")
}

/// A copy's file is named for when it was made and the computer that made
/// it, so they sort oldest first: `20261216T142000123Z-0193b2c4.copy`.
pub fn file_id(made: &DateTime<Utc>, computer: &str) -> String {
    let plain: Vec<char> = computer.chars().filter(|c| *c != '-').collect();
    let short: String = plain[plain.len().saturating_sub(8)..].iter().collect();
    format!("{}-{short}", made.format("%Y%m%dT%H%M%S%3fZ"))
}

/// When a copy was made, from its id.
pub fn made_at(id: &str) -> Option<DateTime<Utc>> {
    let stamp = id.split('-').next()?;
    chrono::NaiveDateTime::parse_from_str(stamp, "%Y%m%dT%H%M%S%3fZ")
        .ok()
        .map(|t| t.and_utc())
}

pub(crate) fn write(folder: &Folder, keys: &Keys, id: &str, manifest: &Manifest) -> Result<()> {
    let json = serde_json::to_vec(manifest)?;
    let sealed = crypto::seal(&keys.seal, &json, label(id).as_bytes())?;
    folder.write(&format!("{COPIES}/{id}.copy"), hex(&sealed).as_bytes())
}

pub(crate) fn read(folder: &Folder, keys: &Keys, id: &str) -> Result<Manifest> {
    let missing = || Error::invalid("That copy isn't in the backup any more.");
    let text = folder
        .read(&format!("{COPIES}/{id}.copy"))?
        .ok_or_else(missing)?;
    let sealed = std::str::from_utf8(&text)
        .ok()
        .and_then(unhex)
        .ok_or_else(broken)?;
    let json = crypto::open(&keys.seal, &sealed, label(id).as_bytes()).ok_or_else(broken)?;
    serde_json::from_slice(&json).map_err(|_| broken())
}

fn broken() -> Error {
    Error::invalid("A copy in the backup is damaged or doesn't belong to this key.")
}

/// The ids of every copy in the backup, oldest first.
pub(crate) fn ids(folder: &Folder) -> Result<Vec<String>> {
    Ok(folder
        .list(COPIES)?
        .into_iter()
        .filter_map(|e| e.name.strip_suffix(".copy").map(str::to_string))
        .filter(|id| made_at(id).is_some())
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_copies_by_when_and_who() {
        let made = DateTime::parse_from_rfc3339("2026-12-16T14:20:00.123Z")
            .unwrap()
            .with_timezone(&Utc);
        let id = file_id(&made, "0193b2c4-5e6f-7a8b-9c0d-1e2f3a4b5c6d");
        assert_eq!(id, "20261216T142000123Z-3a4b5c6d");
        assert_eq!(made_at(&id), Some(made));
        assert_eq!(made_at("nonsense"), None);
    }
}
