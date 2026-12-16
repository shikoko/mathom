//! Keeping a backup tidy and saying what's in it: which copies there are and
//! why each is kept, letting old ones go, deleting contents no copy needs any
//! more, and which computer backs the library up here.
//!
//! Each computer only lets go of its own copies. Contents are only deleted a
//! day after they were written, so a copy another computer is still writing
//! never loses what it just put there.

use std::collections::HashSet;
use std::time::{Duration, SystemTime};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::blobs::{Keys, path};
use super::keep::keep;
use super::make::Computer;
use super::manifest::{self, CopyInfo};
use super::place::Folder;
use super::repo::Repo;
use crate::Result;

const DATA: &str = "data";
const COMPUTERS: &str = "computers";
const WRITER: &str = "writer.json";
/// Contents nothing needs are deleted once they're this old.
const GRACE: Duration = Duration::from_secs(24 * 60 * 60);

/// The names of every file's contents in the backup.
pub(crate) fn stored_names(folder: &Folder) -> Result<HashSet<String>> {
    let mut names = HashSet::new();
    for dir in folder.list(DATA)?.into_iter().filter(|e| e.name.len() == 2) {
        for entry in folder.list(&format!("{DATA}/{}", dir.name))? {
            names.insert(entry.name);
        }
    }
    Ok(names)
}

#[derive(Debug, Serialize, Deserialize)]
struct Named {
    name: String,
}

/// Writes down this computer's name, so copies show where they came from.
pub(crate) fn name_computer(folder: &Folder, who: &Computer) -> Result<()> {
    let file = format!("{COMPUTERS}/{}.json", who.id);
    let text = serde_json::to_vec(&Named {
        name: who.name.clone(),
    })?;
    if folder.read(&file)?.as_deref() != Some(text.as_slice()) {
        folder.write(&file, &text)?;
    }
    Ok(())
}

/// Every copy in the backup, newest first, with why it's kept.
pub fn copies(repo: &Repo, keys: &Keys, me: &str) -> Result<Vec<CopyInfo>> {
    let folder = &repo.folder;
    let ids = manifest::ids(folder)?;
    let mut infos = Vec::new();
    for id in &ids {
        // A copy that can't be read is left out, not a reason to show none.
        if let Ok(copy) = manifest::read(folder, keys, id) {
            infos.push(copy.info(id, me, None));
        }
    }
    let made: Vec<DateTime<Utc>> = infos
        .iter()
        .filter_map(|c| manifest::made_at(&c.id))
        .collect();
    let kept = keep(&made, Utc::now());
    for (info, kept) in infos.iter_mut().zip(kept) {
        info.kept = kept;
    }
    infos.reverse();
    Ok(infos)
}

/// Lets go of this computer's copies the keep rules don't keep, then deletes
/// contents no copy holds.
pub(crate) fn prune(folder: &Folder, keys: &Keys, me: &str, now: DateTime<Utc>) -> Result<()> {
    let short = manifest::file_id(&now, me);
    let mine_suffix = short.split('-').nth(1).unwrap_or_default().to_string();
    let ids: Vec<String> = manifest::ids(folder)?
        .into_iter()
        .filter(|id| id.ends_with(&format!("-{mine_suffix}")))
        .collect();
    let made: Vec<DateTime<Utc>> = ids.iter().filter_map(|id| manifest::made_at(id)).collect();
    for (id, kept) in ids.iter().zip(keep(&made, now)) {
        if kept.is_none() {
            folder.delete(&format!("{}/{id}.copy", manifest::COPIES))?;
        }
    }
    collect(folder, keys)
}

/// Deletes contents that no copy holds, once they're a day old.
fn collect(folder: &Folder, keys: &Keys) -> Result<()> {
    let mut needed = HashSet::new();
    for id in manifest::ids(folder)? {
        // If any copy can't be read, it's not safe to tell what's needed.
        let copy = manifest::read(folder, keys, &id)?;
        needed.insert(copy.db.name);
        needed.extend(copy.files.into_iter().map(|f| f.name));
    }
    let now = SystemTime::now();
    for dir in folder.list(DATA)?.into_iter().filter(|e| e.name.len() == 2) {
        for entry in folder.list(&format!("{DATA}/{}", dir.name))? {
            let old = entry
                .modified
                .and_then(|m| now.duration_since(m).ok())
                .is_some_and(|age| age > GRACE);
            if old && !needed.contains(&entry.name) {
                folder.delete(&path(&entry.name))?;
            }
        }
    }
    Ok(())
}

/// The computer that backs a library up into this backup.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "BackupWriter")]
pub struct Writer {
    pub computer: String,
    pub name: String,
    pub since: String,
}

/// What a backup shows before it's unlocked: when it was started, its
/// newest copy and the computers that made copies. Nothing of the library.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "FoundBackup")]
pub struct Found {
    /// The backup's own folder.
    pub dir: String,
    pub library: String,
    pub made: String,
    pub newest: Option<String>,
    pub copies: u32,
    pub computers: Vec<String>,
}

/// Looks at a backup without its key.
pub fn look(repo: &Repo) -> Result<Found> {
    let folder = &repo.folder;
    let ids = manifest::ids(folder)?;
    let newest = ids
        .last()
        .and_then(|id| manifest::made_at(id))
        .map(|at| at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
    let mut computers = Vec::new();
    for entry in folder.list(COMPUTERS)? {
        let named = folder
            .read(&format!("{COMPUTERS}/{}", entry.name))?
            .and_then(|bytes| serde_json::from_slice::<Named>(&bytes).ok());
        if let Some(named) = named {
            computers.push(named.name);
        }
    }
    Ok(Found {
        dir: repo.dir().display().to_string(),
        library: repo.library().to_string(),
        made: repo.made().to_string(),
        newest,
        copies: ids.len() as u32,
        computers,
    })
}

/// Which computer backs up here, if one said so.
pub fn writer(repo: &Repo) -> Result<Option<Writer>> {
    Ok(repo
        .folder
        .read(WRITER)?
        .and_then(|bytes| serde_json::from_slice(&bytes).ok()))
}

/// Makes `who` the computer that backs up here.
pub fn set_writer(repo: &Repo, who: &Computer) -> Result<()> {
    let writer = Writer {
        computer: who.id.clone(),
        name: who.name.clone(),
        since: crate::store::now(),
    };
    repo.folder
        .write(WRITER, &serde_json::to_vec_pretty(&writer)?)
}
