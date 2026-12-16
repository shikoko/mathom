//! Making a copy. First, while the library holds still, a whole copy of the
//! database and the list of photos and files ([`Store::snapshot`]). Then,
//! without holding anything up, each file whose contents the backup doesn't
//! have yet is sealed and written, and the copy's list last of all, so a copy
//! that's there is always whole.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::UNIX_EPOCH;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::blobs::{self, Keys};
use super::manifest::{self, Changes, CopyInfo, Counts, Manifest, Stored};
use super::prune;
use super::repo::Repo;
use crate::models::{INCOMING, MODELS_DIR};
use crate::scans::SCANS_DIR;
use crate::store::FILES_DIR;
use crate::{Error, Result, Store, db};

/// The folders in the data folder a copy holds, besides the database. 3D
/// models can be left out: they're big.
const FOLDERS: [&str; 3] = [FILES_DIR, SCANS_DIR, crate::vault::VAULT_DIR];

/// What this computer remembers between backups, beside the library: which
/// files it already named, and what the last copy held.
pub const CACHE: &str = "backup-cache.json";

/// The computer making a copy.
#[derive(Debug, Clone)]
pub struct Computer {
    pub id: String,
    pub name: String,
    /// The version of MATHOM it runs.
    pub app: String,
}

/// How a backup is getting on.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "BackupProgress")]
pub struct Progress {
    /// Bytes looked at so far, and in all.
    #[ts(type = "number")]
    pub done: u64,
    #[ts(type = "number")]
    pub of: u64,
    /// The file it's on.
    pub file: String,
    /// Files written to the backup so far.
    pub sent: u32,
}

/// The library held still, ready to be copied.
pub struct Snapshot {
    work: PathBuf,
    db: PathBuf,
    files: Vec<Source>,
    counts: Counts,
    changed_items: u32,
    schema: usize,
}

struct Source {
    path: String,
    full: PathBuf,
    size: u64,
    modified: u128,
}

impl Store {
    /// A whole copy of the database in `work`, and the files a copy holds.
    /// Items changed after `since` (the last copy) are counted.
    pub fn snapshot(&self, work: &Path, models: bool, since: Option<&str>) -> Result<Snapshot> {
        fs::create_dir_all(work)?;
        let db = work.join("library.db");
        let _ = fs::remove_file(&db);
        self.conn
            .execute("VACUUM INTO ?1", [db.to_string_lossy()])?;
        let count = |sql: &str| -> Result<u32> { Ok(self.conn.query_row(sql, [], |r| r.get(0))?) };
        let counts = Counts {
            items: count("SELECT count(*) FROM items")?,
            renewals: count("SELECT count(*) FROM renewals")?,
            files: 0,
        };
        let changed_items = match since {
            Some(since) => self.conn.query_row(
                "SELECT count(*) FROM items WHERE updated_at > ?1",
                [since],
                |r| r.get(0),
            )?,
            None => counts.items,
        };
        let mut files = Vec::new();
        let mut folders: Vec<&str> = FOLDERS.to_vec();
        if models {
            folders.push(MODELS_DIR);
        }
        for folder in folders {
            walk(self.data_dir(), folder, &mut files)?;
        }
        // Models still being looked at before they're kept aren't the library's yet.
        let staged = format!("{MODELS_DIR}/{INCOMING}/");
        files.retain(|f| !f.path.starts_with(&staged));
        let counts = Counts {
            files: files.len() as u32,
            ..counts
        };
        Ok(Snapshot {
            work: work.to_path_buf(),
            db,
            files,
            counts,
            changed_items,
            schema: db::version(&self.conn)?,
        })
    }
}

fn walk(data: &Path, relative: &str, into: &mut Vec<Source>) -> Result<()> {
    let dir = relative
        .split('/')
        .fold(data.to_path_buf(), |p, part| p.join(part));
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let path = format!("{relative}/{name}");
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            walk(data, &path, into)?;
        } else if meta.is_file() {
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos());
            into.push(Source {
                path,
                full: entry.path(),
                size: meta.len(),
                modified,
            });
        }
    }
    Ok(())
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Cache {
    library: String,
    files: BTreeMap<String, Known>,
    last: Option<Last>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Known {
    size: u64,
    modified: u128,
    name: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Last {
    made: String,
    db: String,
    files: BTreeMap<String, String>,
}

fn load_cache(path: &Path, library: &str) -> Cache {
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

/// Makes a copy of `snapshot` in the backup. `None` when nothing changed
/// since the last one, so no copy was needed.
pub fn back_up(
    repo: &Repo,
    keys: &Keys,
    snapshot: Snapshot,
    who: &Computer,
    cache_path: &Path,
    progress: &mut dyn FnMut(&Progress),
    stop: &AtomicBool,
) -> Result<Option<CopyInfo>> {
    let made = back_up_inner(repo, keys, &snapshot, who, cache_path, progress, stop);
    let _ = fs::remove_dir_all(&snapshot.work);
    made
}

fn back_up_inner(
    repo: &Repo,
    keys: &Keys,
    snapshot: &Snapshot,
    who: &Computer,
    cache_path: &Path,
    progress: &mut dyn FnMut(&Progress),
    stop: &AtomicBool,
) -> Result<Option<CopyInfo>> {
    let folder = &repo.folder;
    let mut cache = load_cache(cache_path, repo.library());
    let mut have = prune::stored_names(folder)?;
    let db_size = fs::metadata(&snapshot.db)?.len();
    let mut state = Progress {
        done: 0,
        of: db_size + snapshot.files.iter().map(|f| f.size).sum::<u64>(),
        file: "library".into(),
        sent: 0,
    };
    progress(&state);

    let mut put =
        |full: &Path, path: &str, known: Option<&Known>, state: &mut Progress| -> Result<Stored> {
            if stop.load(Ordering::Relaxed) {
                return Err(Error::invalid("Stopped."));
            }
            let (name, size) = match known {
                Some(k) => (k.name.clone(), k.size),
                None => keys.name(&mut fs::File::open(full)?)?,
            };
            if !have.contains(&name) {
                state.file = path.to_string();
                progress(state);
                let mut source = fs::File::open(full)?;
                folder.write_with(&blobs::path(&name), &mut |out| {
                    blobs::seal(keys, &name, &mut source, out)
                })?;
                have.insert(name.clone());
                state.sent += 1;
            }
            state.done += size;
            Ok(Stored {
                path: path.to_string(),
                name,
                size,
            })
        };

    let db_stored = put(&snapshot.db, "library", None, &mut state)?;
    let mut files = Vec::with_capacity(snapshot.files.len());
    for source in &snapshot.files {
        let known = cache
            .files
            .get(&source.path)
            .filter(|k| k.size == source.size && k.modified == source.modified)
            .cloned();
        match put(&source.full, &source.path, known.as_ref(), &mut state) {
            Ok(stored) => {
                cache.files.insert(
                    source.path.clone(),
                    Known {
                        size: stored.size,
                        modified: source.modified,
                        name: stored.name.clone(),
                    },
                );
                files.push(stored);
            }
            // Deleted since the list was made: it isn't in the library any more.
            Err(Error::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
    let listed: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
    cache.files.retain(|path, _| listed.contains(path.as_str()));

    let now_list: BTreeMap<String, String> = files
        .iter()
        .map(|f| (f.path.clone(), f.name.clone()))
        .collect();
    let changes = match &cache.last {
        Some(last) if last.db == db_stored.name && last.files == now_list => {
            save_cache(cache_path, &cache)?;
            return Ok(None);
        }
        Some(last) => Changes {
            items: snapshot.changed_items,
            files_added: now_list
                .keys()
                .filter(|p| !last.files.contains_key(*p))
                .count() as u32,
            files_removed: last
                .files
                .keys()
                .filter(|p| !now_list.contains_key(*p))
                .count() as u32,
            first: false,
        },
        None => Changes {
            items: snapshot.changed_items,
            files_added: files.len() as u32,
            files_removed: 0,
            first: true,
        },
    };

    let made = Utc::now();
    let id = manifest::file_id(&made, &who.id);
    let copy = Manifest {
        format: Manifest::new_format(),
        library: repo.library().to_string(),
        made: made.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        computer: who.id.clone(),
        computer_name: who.name.clone(),
        app: who.app.clone(),
        schema: snapshot.schema,
        db: db_stored,
        files,
        counts: snapshot.counts.clone(),
        changes,
    };
    manifest::write(folder, keys, &id, &copy)?;
    prune::name_computer(folder, who)?;
    cache.last = Some(Last {
        made: copy.made.clone(),
        db: copy.db.name.clone(),
        files: now_list,
    });
    save_cache(cache_path, &cache)?;
    // Letting old copies go can wait for the next one if it fails now.
    let _ = prune::prune(folder, keys, &who.id, made);
    state.file = String::new();
    state.done = state.of;
    progress(&state);
    Ok(Some(copy.info(&id, &who.id, None)))
}

fn save_cache(path: &Path, cache: &Cache) -> Result<()> {
    fs::write(path, serde_json::to_vec(cache)?)?;
    Ok(())
}

/// Forgets what the last copy held, so the next one is made whatever changed.
pub fn forget_cache(cache_path: &Path) {
    let _ = fs::remove_file(cache_path);
}
