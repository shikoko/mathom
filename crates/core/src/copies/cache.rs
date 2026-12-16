//! What a computer remembers between backups, beside the library: which
//! files it already named, so they aren't read again, and what the last copy
//! held, to tell what changed since.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::Result;

/// Where it's kept, in the data folder.
pub const CACHE: &str = "backup-cache.json";

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Cache {
    pub(super) library: String,
    pub(super) files: BTreeMap<String, Known>,
    pub(super) last: Option<Last>,
}

/// A file already named: if its size and time haven't changed, neither has
/// its name.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Known {
    pub(super) size: u64,
    pub(super) modified: u128,
    pub(super) name: String,
}

/// What the last copy held: the name its database is stored under, and each
/// file's.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Last {
    pub(super) made: String,
    pub(super) db: String,
    pub(super) files: BTreeMap<String, String>,
}

pub(super) fn load_cache(path: &Path, library: &str) -> Cache {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Cache>(&bytes).ok())
        .filter(|c| c.library == library)
        .unwrap_or_else(|| Cache {
            library: library.to_string(),
            ..Cache::default()
        })
}

/// When the last copy this computer made was, to count what changed since.
pub fn last_copy(cache: &Path, library: &str) -> Option<String> {
    load_cache(cache, library).last.map(|l| l.made)
}

/// When a file last changed, as the cache remembers it.
pub(super) fn modified_of(meta: &fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos())
}

/// A file brought back from a copy: its path, the name it's stored under,
/// its size and when it changed.
pub(super) type BroughtBack = (String, String, u64, u128);

/// Remembers the copy made at `made` as the one the library came from, so
/// the next copy says what changed since and doesn't read every file again.
/// That copy is still made, even if nothing changed: the backup's newest
/// copy may not be this one.
pub(super) fn remember(
    path: &Path,
    library: &str,
    made: &str,
    files: &[BroughtBack],
) -> Result<()> {
    let cache = Cache {
        library: library.to_string(),
        files: files
            .iter()
            .map(|(path, name, size, modified)| {
                let known = Known {
                    size: *size,
                    modified: *modified,
                    name: name.clone(),
                };
                (path.clone(), known)
            })
            .collect(),
        last: Some(Last {
            made: made.to_string(),
            // Never the name of a database, so it never matches.
            db: String::new(),
            files: files
                .iter()
                .map(|(path, name, ..)| (path.clone(), name.clone()))
                .collect(),
        }),
    };
    save_cache(path, &cache)
}

pub(super) fn save_cache(path: &Path, cache: &Cache) -> Result<()> {
    fs::write(path, serde_json::to_vec(cache)?)?;
    Ok(())
}

/// Forgets what the last copy held, so the next one is made whatever changed.
pub fn forget_cache(cache_path: &Path) {
    let _ = fs::remove_file(cache_path);
}
