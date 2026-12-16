//! Backup in the desktop app: Settings › Backup's commands, the copies made
//! every hour or day while MATHOM runs, and putting a copy back, here or on
//! a new computer. The copies themselves are `mathom_core::copies`.
//!
//! The backup key is kept in the system's store for secrets (`crate::keys`),
//! so copies are made without asking for the passphrase.

mod places;
pub mod restore;
pub mod run;
mod settings;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::thread;
use std::time::{Duration, Instant};

use chrono::Utc;
use mathom_core::copies::{self, Folder, Progress, Repo, Restored, Writer};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

use crate::AppState;
use crate::keys::{self, Kept};
pub use places::Place;
pub use restore::finish_at_start;
pub use settings::Every;
use settings::Saved;

type Result<T> = std::result::Result<T, String>;

/// Tells Settings how backup is getting on: sent with the status.
const CHANGED: &str = "backup-changed";

pub struct BackupState {
    data: PathBuf,
    /// This computer's name, as copies show it.
    name: String,
    running: AtomicBool,
    stop: AtomicBool,
    progress: Mutex<Option<Progress>>,
    /// Another computer backs this library up to the same folder.
    other_writer: Mutex<Option<Writer>>,
    /// A copy put back as MATHOM started, to say so.
    restored: Mutex<Option<Restored>>,
    /// A backup opened to put back here, from the first-run screen.
    opened: Mutex<Option<(Repo, copies::Keys)>>,
}

impl BackupState {
    pub fn new(data: &Path, restored: Option<Restored>) -> Self {
        BackupState {
            data: data.to_path_buf(),
            name: places::computer_name(),
            running: AtomicBool::new(false),
            stop: AtomicBool::new(false),
            progress: Mutex::new(None),
            other_writer: Mutex::new(None),
            restored: Mutex::new(restored),
            opened: Mutex::new(None),
        }
    }

    fn me(&self, saved: &Saved) -> copies::Computer {
        copies::Computer {
            id: saved.computer.clone(),
            name: self.name.clone(),
            app: env!("CARGO_PKG_VERSION").to_string(),
        }
    }
}

/// Backup as Settings shows it.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "BackupStatus")]
pub struct Status {
    /// Backing up from this computer.
    pub on: bool,
    /// The folder picked.
    pub folder: Option<String>,
    /// The cloud drive that keeps it in step, if MATHOM knows it.
    pub service: Option<String>,
    pub every: Every,
    pub models: bool,
    pub key_store: Option<Kept>,
    pub last_ok: Option<String>,
    pub error: Option<String>,
    /// When the next copy is due, if they're made on their own.
    pub next: Option<String>,
    /// A backup or a put-back running now.
    pub progress: Option<Progress>,
    pub other_writer: Option<Writer>,
    /// This computer's name.
    pub computer: String,
    pub restored: Option<Restored>,
}

fn status_of(state: &BackupState) -> Status {
    let saved = settings::load(&state.data);
    let found = places::found();
    Status {
        on: saved.on,
        service: saved
            .folder
            .as_deref()
            .and_then(|f| places::service_of(f, &found)),
        folder: saved.folder.clone(),
        every: saved.every,
        models: saved.models,
        key_store: saved.kept,
        last_ok: saved.last_ok.clone(),
        error: saved.error.clone(),
        next: saved.next().map(|at| at.to_rfc3339()),
        progress: state.progress.lock().ok().and_then(|p| p.clone()),
        other_writer: state.other_writer.lock().ok().and_then(|w| w.clone()),
        computer: state.name.clone(),
        restored: state.restored.lock().ok().and_then(|r| r.clone()),
    }
}

/// Sends Settings the status as it is now.
fn changed(app: &AppHandle) {
    let _ = app.emit(CHANGED, status_of(&app.state::<BackupState>()));
}

#[tauri::command]
pub fn backup_status(state: State<'_, BackupState>) -> Status {
    status_of(&state)
}

/// Folders MATHOM found for backups: cloud drives' and disks.
#[tauri::command]
pub async fn backup_places() -> Vec<Place> {
    tauri::async_runtime::spawn_blocking(places::found)
        .await
        .unwrap_or_default()
}

/// What a set-up gives back: the recovery key, shown once.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "BackupSetUp")]
pub struct SetUp {
    pub recovery_key: String,
    /// The folder already had this library's backup: it carries on, and
    /// this recovery key replaces the one made before.
    pub carried_on: bool,
    pub key_store: Kept,
}

/// Makes the backup in `folder`, locked with `passphrase`, and keeps its
/// key on this computer. Copies start once `start_backup` says how often.
#[tauri::command]
pub async fn set_up_backup(app: AppHandle, folder: String, passphrase: String) -> Result<SetUp> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<BackupState>();
        let library = {
            let library = app.state::<AppState>();
            let store = library.0.lock().map_err(|_| busy())?;
            store.library_id().map_err(|e| e.to_string())?
        };
        let made =
            Repo::create(Path::new(&folder), &library, &passphrase).map_err(|e| e.to_string())?;
        let kept = keys::save(&state.data, keys::BACKUP, &copies::key_to_text(&made.key))?;
        settings::change(&state.data, |s| {
            s.on = false;
            s.dir = Some(made.repo.dir().display().to_string());
            s.folder = Some(folder.clone());
            s.kept = Some(kept);
            s.last_ok = None;
            s.error = None;
        })?;
        // A cache from another backup would hide what this one lacks.
        copies::forget_cache(&state.data.join(copies::CACHE));
        Ok(SetUp {
            recovery_key: made.recovery,
            carried_on: made.carried_on,
            key_store: kept,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Starts backing up from this computer, and makes the first copy.
#[tauri::command]
pub fn start_backup(app: AppHandle, every: Every, models: bool) -> Result<Status> {
    let state = app.state::<BackupState>();
    let saved = settings::load(&state.data);
    if saved.dir.is_none() || saved.kept.is_none() {
        return Err("Set up where backups go first.".into());
    }
    settings::change(&state.data, |s| {
        s.on = true;
        s.every = every;
        s.models = models;
    })?;
    if let Ok(mut other) = state.other_writer.lock() {
        *other = None;
    }
    // This computer backs up here now, even if another one did.
    if let Ok((repo, _)) = run::open_mine(&state.data, &settings::load(&state.data)) {
        let _ = copies::set_writer(&repo, &state.me(&saved));
    }
    run::start(app.clone());
    Ok(status_of(&state))
}

/// How often copies are made, and whether 3D scans go in.
#[tauri::command]
pub fn set_backup(app: AppHandle, every: Option<Every>, models: Option<bool>) -> Result<Status> {
    let state = app.state::<BackupState>();
    settings::change(&state.data, |s| {
        if let Some(every) = every {
            s.every = every;
        }
        if let Some(models) = models {
            s.models = models;
        }
    })?;
    changed(&app);
    Ok(status_of(&state))
}

/// Locks the backup with a new passphrase. The recovery key stays.
#[tauri::command]
pub async fn set_backup_passphrase(app: AppHandle, passphrase: String) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<BackupState>();
        let (mut repo, key) = run::open_mine(&state.data, &settings::load(&state.data))?;
        repo.set_passphrase(&key, &passphrase)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Another computer backed this library up to the same folder: this one
/// takes over from it.
#[tauri::command]
pub fn back_up_here_instead(app: AppHandle) -> Result<Status> {
    let state = app.state::<BackupState>();
    let saved = settings::load(&state.data);
    let (repo, _) = run::open_mine(&state.data, &saved)?;
    copies::set_writer(&repo, &state.me(&saved)).map_err(|e| e.to_string())?;
    if let Ok(mut other) = state.other_writer.lock() {
        *other = None;
    }
    run::start(app.clone());
    Ok(status_of(&state))
}

/// Stops backing up from this computer and forgets the key here. The
/// copies stay where they are, and open with the passphrase.
#[tauri::command]
pub fn turn_off_backup(app: AppHandle) -> Result<Status> {
    let state = app.state::<BackupState>();
    state.stop.store(true, std::sync::atomic::Ordering::Relaxed);
    keys::forget(&state.data, keys::BACKUP)?;
    settings::change(&state.data, |s| {
        let computer = std::mem::take(&mut s.computer);
        *s = Saved {
            computer,
            every: s.every,
            models: s.models,
            ..Saved::default()
        };
    })?;
    copies::forget_cache(&state.data.join(copies::CACHE));
    if let Ok(mut other) = state.other_writer.lock() {
        *other = None;
    }
    changed(&app);
    Ok(status_of(&state))
}

/// Settings has said a copy was put back: it isn't said again.
#[tauri::command]
pub fn forget_restored(state: State<'_, BackupState>) {
    if let Ok(mut restored) = state.restored.lock() {
        *restored = None;
    }
}

fn busy() -> String {
    "The library is busy after an error. Restart MATHOM.".into()
}

/// Makes a copy whenever one is due, while MATHOM runs. One that failed is
/// tried again ten minutes later, not every minute. Every ten minutes it also
/// looks whether another computer took over backing up.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut tried: Option<Instant> = None;
        let mut looked: Option<Instant> = None;
        thread::sleep(Duration::from_secs(20));
        loop {
            if looked.is_none_or(|at| at.elapsed() > Duration::from_secs(10 * 60)) {
                looked = Some(Instant::now());
                run::look_at_writer(&app);
            }
            let state = app.state::<BackupState>();
            let saved = settings::load(&state.data);
            let due = saved.next().is_some_and(|next| next <= Utc::now());
            let rested = tried.is_none_or(|at| at.elapsed() > Duration::from_secs(10 * 60));
            if due && rested && !run::is_running(&state) {
                tried = Some(Instant::now());
                let _ = run::run(&app);
            }
            thread::sleep(Duration::from_secs(60));
        }
    });
}

/// The backup's folder as it was picked: the folder holding MATHOM's.
fn picked_of(dir: &Path) -> PathBuf {
    let parent = dir.parent().unwrap_or(dir);
    match parent.file_name() {
        Some(name) if name == copies::ROOT => parent.parent().unwrap_or(parent).to_path_buf(),
        _ => dir.to_path_buf(),
    }
}

/// A backup's folder, opened.
fn open_dir(dir: &str) -> Result<Repo> {
    if !Path::new(dir).is_dir() {
        return Err(format!(
            "Couldn't reach the backup folder, {dir}. If it's on a disk, plug it in."
        ));
    }
    Repo::open(Folder::at(PathBuf::from(dir))).map_err(|e| e.to_string())
}
