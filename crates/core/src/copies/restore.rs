//! Bringing a copy back. Everything is opened into a folder beside the
//! library first, and only when it's all there does MATHOM swap it in, the
//! next time it starts, before it opens the library. Whatever it replaced is
//! moved to `replaced/` in the data folder, not deleted.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::blobs::{self, Keys};
use super::cache::{self, BroughtBack, CACHE};
use super::make::Progress;
use super::manifest;
use super::repo::Repo;
use crate::models::MODELS_DIR;
use crate::scans::SCANS_DIR;
use crate::store::{DB_FILE, FILES_DIR};
use crate::vault::VAULT_DIR;
use crate::{Error, Result, db};

/// Where a copy is opened before it's swapped in.
pub const RESTORING: &str = "restoring";
/// Where the library a copy replaced goes.
pub const REPLACED: &str = "replaced";
/// Written last, once everything is in `restoring/`.
const READY: &str = "restored.json";
const MOVING_OUT: &str = "moving-out";
const MOVING_IN: &str = "moving-in";

/// A copy that was brought back.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RestoredCopy")]
pub struct Restored {
    pub library: String,
    pub copy: String,
    pub made: String,
    /// The computer that made it.
    pub computer: String,
    /// The backup folder it came from.
    pub from: String,
    /// It came onto a computer that hadn't had this library.
    pub new_computer: bool,
}

/// Opens copy `id` into `data/restoring/`, ready to be swapped in when
/// MATHOM next starts. On a new computer, the vault's unlocking with this
/// computer (Windows Hello) is left out: it's set up again there.
pub fn restore(
    repo: &Repo,
    keys: &Keys,
    id: &str,
    data: &Path,
    new_computer: bool,
    progress: &mut dyn FnMut(&Progress),
    stop: &AtomicBool,
) -> Result<Restored> {
    let copy = manifest::read(&repo.folder, keys, id)?;
    if copy.schema > db::latest() {
        return Err(Error::invalid(
            "This copy was made by a newer version of MATHOM. Update MATHOM to bring it back.",
        ));
    }
    let staging = data.join(RESTORING);
    if staging.join(MOVING_OUT).exists() || staging.join(MOVING_IN).exists() {
        return Err(Error::invalid(
            "A copy is still being put back. Restart MATHOM to finish it.",
        ));
    }
    if staging.exists() {
        fs::remove_dir_all(&staging)?;
    }
    fs::create_dir_all(&staging)?;
    let opened = (|| {
        let mut state = Progress {
            done: 0,
            of: copy.db.size + copy.files.iter().map(|f| f.size).sum::<u64>(),
            file: "library".into(),
            sent: 0,
        };
        let mut take = |name: &str, to: PathBuf, path: &str, size: u64| -> Result<()> {
            if stop.load(Ordering::Relaxed) {
                return Err(Error::invalid("Stopped."));
            }
            state.file = path.to_string();
            progress(&state);
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = std::io::BufWriter::new(fs::File::create(&to)?);
            let mut sealed = repo.folder.open(&blobs::path(name))?;
            let written = blobs::open(keys, name, &mut sealed, &mut out)?;
            if written != size {
                return Err(Error::invalid(format!("{path} came back the wrong size.")));
            }
            state.done += size;
            state.sent += 1;
            Ok(())
        };
        take(
            &copy.db.name,
            staging.join(DB_FILE),
            "library",
            copy.db.size,
        )?;
        for file in &copy.files {
            take(
                &file.name,
                inside(&staging, &file.path)?,
                &file.path,
                file.size,
            )?;
        }
        if new_computer {
            let conn = Connection::open(staging.join(DB_FILE))?;
            conn.execute("DELETE FROM vault_keys WHERE slot = 'device'", [])?;
        }
        let restored = Restored {
            library: copy.library.clone(),
            copy: id.to_string(),
            made: copy.made.clone(),
            computer: copy.computer_name.clone(),
            from: repo.dir().display().to_string(),
            new_computer,
        };
        fs::write(staging.join(READY), serde_json::to_vec_pretty(&restored)?)?;
        Ok(restored)
    })();
    if opened.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    opened
}

/// After [`restore`] opened copy `id`, makes backups carry on from it: the
/// next copy says what changed since this one, and doesn't read again the
/// files it brought back. Swapped in with the library.
pub fn carry_on_from(repo: &Repo, keys: &Keys, id: &str, data: &Path) -> Result<()> {
    let copy = manifest::read(&repo.folder, keys, id)?;
    let staging = data.join(RESTORING);
    let mut files: Vec<BroughtBack> = Vec::with_capacity(copy.files.len());
    for file in &copy.files {
        let meta = fs::metadata(inside(&staging, &file.path)?)?;
        let modified = cache::modified_of(&meta);
        files.push((file.path.clone(), file.name.clone(), meta.len(), modified));
    }
    cache::remember(&staging.join(CACHE), &copy.library, &copy.made, &files)
}

/// Where a file in a copy goes inside `dir`. A path that would leave it is
/// refused.
fn inside(dir: &Path, relative: &str) -> Result<PathBuf> {
    let path = Path::new(relative);
    let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
    let known = [FILES_DIR, SCANS_DIR, VAULT_DIR, MODELS_DIR]
        .iter()
        .any(|top| relative.starts_with(&format!("{top}/")));
    if !plain || !known {
        return Err(Error::invalid(
            "A copy in the backup lists a file in a place it can't go.",
        ));
    }
    Ok(relative
        .split('/')
        .fold(dir.to_path_buf(), |p, part| p.join(part)))
}

/// Swaps in a copy opened by [`restore`], if there's one waiting. Called as
/// MATHOM starts, before it opens the library. A copy that was cut short is
/// thrown away instead. The library it replaces is kept in `replaced/` until
/// the next copy is put back.
///
/// Each step leaves a mark, so if MATHOM stops halfway the next start picks
/// up where it left off instead of mixing the two libraries.
pub fn finish_restore(data: &Path) -> Result<Option<Restored>> {
    let staging = data.join(RESTORING);
    if !staging.is_dir() {
        return Ok(None);
    }
    let Some(restored) = fs::read(staging.join(READY))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Restored>(&bytes).ok())
    else {
        fs::remove_dir_all(&staging)?;
        return Ok(None);
    };
    let replaced = data.join(REPLACED);
    if !staging.join(MOVING_OUT).exists() && !staging.join(MOVING_IN).exists() {
        if replaced.exists() {
            fs::remove_dir_all(&replaced)?;
        }
        fs::create_dir_all(&replaced)?;
        fs::write(staging.join(MOVING_OUT), b"")?;
    }
    if !staging.join(MOVING_IN).exists() {
        // A copy made without 3D models keeps the ones already here.
        let has_models = staging.join(MODELS_DIR).is_dir();
        let wal = format!("{DB_FILE}-wal");
        let shm = format!("{DB_FILE}-shm");
        let mut parts = vec![
            DB_FILE,
            wal.as_str(),
            shm.as_str(),
            FILES_DIR,
            SCANS_DIR,
            VAULT_DIR,
        ];
        if has_models {
            parts.push(MODELS_DIR);
        }
        for part in &parts {
            let (here, there) = (data.join(part), replaced.join(part));
            if here.exists() && !there.exists() {
                fs::rename(&here, &there)?;
            }
        }
        fs::write(staging.join(MOVING_IN), b"")?;
    }
    let marks = [READY, MOVING_OUT, MOVING_IN];
    for entry in fs::read_dir(&staging)?.flatten() {
        if !marks.iter().any(|m| entry.file_name() == *m) {
            fs::rename(entry.path(), data.join(entry.file_name()))?;
        }
    }
    fs::remove_dir_all(&staging)?;
    Ok(Some(restored))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_paths_that_leave_the_data_folder() {
        let dir = Path::new("/data");
        assert!(inside(dir, "files/0193/photo.jpg").is_ok());
        assert!(inside(dir, "files/../../etc/passwd").is_err());
        assert!(inside(dir, "/etc/passwd").is_err());
        assert!(inside(dir, "mathom.db").is_err());
        assert!(inside(dir, "keys.json").is_err());
    }
}
