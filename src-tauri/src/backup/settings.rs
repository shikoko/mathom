//! What this computer remembers about its backup: where it goes, how often,
//! where the key is kept and how the last one went. In `backup.json` in the
//! data folder, never in the library: a library put back from a backup would
//! bring another computer's along.

use std::fs;
use std::path::Path;

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::keys::Kept;

const FILE: &str = "backup.json";

/// How often a copy is made while MATHOM runs.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(rename = "BackupEvery")]
pub enum Every {
    #[default]
    Hour,
    Day,
    /// Only when "Back up now" is pressed.
    Asked,
}

impl Every {
    fn gap(self) -> Option<Duration> {
        match self {
            Every::Hour => Some(Duration::hours(1)),
            Every::Day => Some(Duration::days(1)),
            Every::Asked => None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Saved {
    /// Backing up from this computer.
    pub on: bool,
    /// The folder picked, as it was picked.
    pub folder: Option<String>,
    /// The backup's own folder, inside it.
    pub dir: Option<String>,
    /// This computer, as copies name it. Made once.
    pub computer: String,
    pub every: Every,
    /// 3D scans go in too.
    pub models: bool,
    /// Where this computer keeps the backup key.
    pub kept: Option<Kept>,
    /// The last time a backup went through, whether or not anything had changed.
    pub last_ok: Option<String>,
    /// What went wrong the last time, if it did.
    pub error: Option<String>,
}

impl Default for Saved {
    fn default() -> Self {
        Saved {
            on: false,
            folder: None,
            dir: None,
            computer: String::new(),
            every: Every::Hour,
            models: true,
            kept: None,
            last_ok: None,
            error: None,
        }
    }
}

impl Saved {
    /// When the next copy is due, if one is made on its own.
    pub fn next(&self) -> Option<DateTime<Utc>> {
        if !self.on {
            return None;
        }
        let gap = self.every.gap()?;
        let last = self
            .last_ok
            .as_deref()
            .and_then(|t| t.parse::<DateTime<Utc>>().ok());
        Some(last.map_or_else(Utc::now, |last| last + gap))
    }
}

pub fn load(data: &Path) -> Saved {
    let mut saved: Saved = fs::read(data.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    if saved.computer.is_empty() {
        saved.computer = mathom_core::copies::new_computer_id();
        let _ = save(data, &saved);
    }
    saved
}

pub fn save(data: &Path, saved: &Saved) -> Result<(), String> {
    let text = serde_json::to_vec_pretty(saved).map_err(|e| e.to_string())?;
    fs::write(data.join(FILE), text).map_err(|e| format!("Couldn't save the backup settings: {e}"))
}

/// Changes the settings and saves them.
pub fn change(data: &Path, f: impl FnOnce(&mut Saved)) -> Result<Saved, String> {
    let mut saved = load(data);
    f(&mut saved);
    save(data, &saved)?;
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_computer_gets_its_id_once() {
        let dir = tempfile::tempdir().unwrap();
        let first = load(dir.path());
        assert!(!first.computer.is_empty());
        assert!(first.models && !first.on);
        assert_eq!(load(dir.path()).computer, first.computer);
    }

    #[test]
    fn the_next_copy_follows_the_last() {
        let mut saved = Saved {
            on: true,
            ..Saved::default()
        };
        saved.last_ok = Some("2026-12-16T14:00:00.000Z".into());
        assert_eq!(
            saved.next().unwrap().to_rfc3339(),
            "2026-12-16T15:00:00+00:00"
        );
        saved.every = Every::Day;
        assert_eq!(
            saved.next().unwrap().to_rfc3339(),
            "2026-12-17T14:00:00+00:00"
        );
        saved.every = Every::Asked;
        assert!(saved.next().is_none());
    }
}
