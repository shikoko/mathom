//! A library's backup folder: what it's called, the key that opens it (wrapped
//! by the passphrase and by the recovery key, like the vault's), and finding
//! one on a computer that has nothing yet.
//!
//! `mathom-backup.json` is the only file in it that isn't encrypted. It says
//! which library this is and holds the wrapped keys, so it can be opened on a
//! new computer with what you typed and nothing else.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::blobs::{hex, unhex};
use super::place::{Folder, ROOT};
use crate::crypto::{self, Cost, Secret, recovery};
use crate::store::now;
use crate::{Error, Result};

pub const CONFIG: &str = "mathom-backup.json";
const FORMAT: u32 = 1;
const MIN_PASSPHRASE: usize = 8;
const CHECK: &str = "mathom backup check";

/// What opens a backup on a computer that doesn't have its key.
pub enum Unlock<'a> {
    Passphrase(&'a str),
    Recovery(&'a str),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Config {
    format: u32,
    library: String,
    made: String,
    /// The library's id sealed with the key, to tell a key that belongs.
    check: String,
    slots: Vec<Slot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Slot {
    slot: String,
    salt: String,
    cost: String,
    key: String,
}

/// An opened backup folder.
#[derive(Debug, Clone)]
pub struct Repo {
    pub(crate) folder: Folder,
    config: Config,
}

impl Repo {
    /// Starts backing up `library` into the folder `picked`, locked with
    /// `passphrase`. Hands back the key and the recovery key, shown once.
    ///
    /// When the folder already holds this library's backup, as after
    /// restoring it here, the passphrase has to open it: then the backup
    /// carries on, with no new recovery key.
    pub fn create(
        picked: &Path,
        library: &str,
        passphrase: &str,
    ) -> Result<(Repo, Secret, Option<String>)> {
        if passphrase.chars().count() < MIN_PASSPHRASE {
            return Err(Error::invalid(
                "Use at least 8 characters. A few words work well.",
            ));
        }
        let folder = Folder::for_library(picked, library);
        if folder.exists(CONFIG) {
            let repo = Repo::open(folder)?;
            let key = repo.unlock(Unlock::Passphrase(passphrase)).map_err(|_| {
                Error::invalid(
                    "That folder already has a backup of this library, locked with another \
                     passphrase. Type that one, or pick another folder.",
                )
            })?;
            return Ok((repo, key, None));
        }
        let key = Secret::random()?;
        let recovery_bytes = recovery::generate()?;
        let config = Config {
            format: FORMAT,
            library: library.to_string(),
            made: now(),
            check: hex(&crypto::seal(&key, library.as_bytes(), CHECK.as_bytes())?),
            slots: vec![
                slot("passphrase", passphrase.as_bytes(), &key)?,
                slot("recovery", recovery_bytes.as_slice(), &key)?,
            ],
        };
        let repo = Repo { folder, config };
        repo.save()?;
        Ok((repo, key, Some(recovery::format(&recovery_bytes))))
    }

    /// The backup in a library's folder.
    pub fn open(folder: Folder) -> Result<Repo> {
        let bytes = folder.read(CONFIG)?.ok_or_else(|| {
            Error::invalid(format!(
                "There's no MATHOM backup in {}.",
                folder.dir().display()
            ))
        })?;
        let config: Config = serde_json::from_slice(&bytes)
            .map_err(|e| Error::invalid(format!("The backup's settings can't be read: {e}")))?;
        if config.format > FORMAT {
            return Err(Error::invalid(
                "This backup was made by a newer version of MATHOM. Update MATHOM to open it.",
            ));
        }
        Ok(Repo { folder, config })
    }

    pub fn library(&self) -> &str {
        &self.config.library
    }

    pub fn dir(&self) -> &Path {
        self.folder.dir()
    }

    /// The key, from the passphrase or the recovery key.
    pub fn unlock(&self, how: Unlock) -> Result<Secret> {
        let (name, input) = match how {
            Unlock::Passphrase(text) => ("passphrase", text.as_bytes().to_vec()),
            Unlock::Recovery(text) => {
                let bytes = recovery::parse(text).ok_or_else(|| {
                    Error::invalid(
                        "That isn't a recovery key. It's 8 groups of 4 letters and numbers.",
                    )
                })?;
                ("recovery", bytes.to_vec())
            }
        };
        let wrong = || match name {
            "passphrase" => Error::invalid("That passphrase doesn't open this backup."),
            _ => Error::invalid("That recovery key doesn't open this backup."),
        };
        let slot = self
            .config
            .slots
            .iter()
            .find(|s| s.slot == name)
            .ok_or_else(wrong)?;
        let cost = Cost::parse(&slot.cost).ok_or_else(wrong)?;
        let kek = crypto::derive(&input, &unhex(&slot.salt).ok_or_else(wrong)?, cost)?;
        let key = crypto::unwrap_as(&kek, &unhex(&slot.key).ok_or_else(wrong)?, &label(name))
            .ok_or_else(wrong)?;
        Ok(key)
    }

    /// Whether `key` is this backup's, like the one this computer kept.
    pub fn fits(&self, key: &Secret) -> bool {
        unhex(&self.config.check)
            .and_then(|sealed| crypto::open(key, &sealed, CHECK.as_bytes()))
            .is_some_and(|plain| plain.as_slice() == self.config.library.as_bytes())
    }

    /// Locks the backup with a new passphrase. The recovery key stays.
    pub fn set_passphrase(&mut self, key: &Secret, passphrase: &str) -> Result<()> {
        if passphrase.chars().count() < MIN_PASSPHRASE {
            return Err(Error::invalid(
                "Use at least 8 characters. A few words work well.",
            ));
        }
        if !self.fits(key) {
            return Err(Error::invalid(
                "This computer's backup key doesn't open that backup.",
            ));
        }
        let new = slot("passphrase", passphrase.as_bytes(), key)?;
        self.config.slots.retain(|s| s.slot != "passphrase");
        self.config.slots.insert(0, new);
        self.save()
    }

    fn save(&self) -> Result<()> {
        let text = serde_json::to_vec_pretty(&self.config)?;
        self.folder.write(CONFIG, &text)
    }
}

fn label(slot: &str) -> String {
    format!("mathom backup key/{slot}")
}

fn slot(name: &str, input: &[u8], key: &Secret) -> Result<Slot> {
    let salt = crypto::new_salt()?;
    let cost = if cfg!(test) {
        Cost {
            memory: 64,
            passes: 1,
            lanes: 1,
        }
    } else {
        Cost::DEFAULT
    };
    let kek = crypto::derive(input, &salt, cost)?;
    Ok(Slot {
        slot: name.to_string(),
        salt: hex(&salt),
        cost: cost.to_text(),
        key: hex(&crypto::wrap_as(&kek, key, &label(name))?),
    })
}

/// The backups in or under the folder `picked`: picked may be the folder
/// chosen when backing up, its MATHOM folder, or one library's folder.
pub fn find(picked: &Path) -> Vec<Repo> {
    let mut dirs: Vec<PathBuf> = vec![picked.to_path_buf()];
    for parent in [picked.to_path_buf(), picked.join(ROOT)] {
        if let Ok(entries) = std::fs::read_dir(&parent) {
            dirs.extend(entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()));
        }
    }
    let mut found: Vec<Repo> = dirs
        .into_iter()
        .filter(|dir| dir.join(CONFIG).is_file())
        .filter_map(|dir| Repo::open(Folder::at(dir)).ok())
        .collect();
    found.sort_by(|a, b| a.dir().cmp(b.dir()));
    found.dedup_by(|a, b| a.dir() == b.dir());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_with_the_passphrase_or_the_recovery_key() {
        let dir = tempfile::tempdir().unwrap();
        let (repo, key, recovery) = Repo::create(dir.path(), "lib-1", "correct horse").unwrap();
        let recovery = recovery.unwrap();
        assert!(dir.path().join("MATHOM/lib-1").join(CONFIG).is_file());

        let found = find(dir.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].library(), "lib-1");
        let opened = &found[0];
        let by_passphrase = opened.unlock(Unlock::Passphrase("correct horse")).unwrap();
        assert_eq!(by_passphrase.bytes(), key.bytes());
        let by_recovery = opened
            .unlock(Unlock::Recovery(&recovery.to_lowercase()))
            .unwrap();
        assert_eq!(by_recovery.bytes(), key.bytes());
        assert!(opened.unlock(Unlock::Passphrase("correct horsf")).is_err());
        assert!(opened.fits(&key));
        assert!(!opened.fits(&Secret::random().unwrap()));

        // Also found from the MATHOM folder, or the library's own.
        assert_eq!(find(&dir.path().join("MATHOM")).len(), 1);
        assert_eq!(find(&dir.path().join("MATHOM/lib-1")).len(), 1);
        assert!(find(&dir.path().join("nowhere")).is_empty());
        drop(repo);
    }

    #[test]
    fn carries_on_with_a_backup_already_there() {
        let dir = tempfile::tempdir().unwrap();
        let (_, key, _) = Repo::create(dir.path(), "lib-1", "correct horse").unwrap();
        let (_, again, recovery) = Repo::create(dir.path(), "lib-1", "correct horse").unwrap();
        assert_eq!(again.bytes(), key.bytes());
        assert!(recovery.is_none());
        assert!(Repo::create(dir.path(), "lib-1", "another passphrase").is_err());
        assert!(Repo::create(dir.path(), "lib-2", "short").is_err());
    }

    #[test]
    fn changes_the_passphrase_and_keeps_the_recovery_key() {
        let dir = tempfile::tempdir().unwrap();
        let (mut repo, key, recovery) = Repo::create(dir.path(), "lib-1", "correct horse").unwrap();
        repo.set_passphrase(&key, "battery staple").unwrap();
        let repo = Repo::open(Folder::for_library(dir.path(), "lib-1")).unwrap();
        assert!(repo.unlock(Unlock::Passphrase("correct horse")).is_err());
        assert!(repo.unlock(Unlock::Passphrase("battery staple")).is_ok());
        assert!(repo.unlock(Unlock::Recovery(&recovery.unwrap())).is_ok());
    }
}
