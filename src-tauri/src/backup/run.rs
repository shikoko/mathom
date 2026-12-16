//! Making a copy, listing them, and putting one back on this computer.

use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use chrono::{SecondsFormat, Utc};
use mathom_core::Secret;
use mathom_core::copies::{self, CopyInfo, Keys, Repo};
use tauri::{AppHandle, Emitter, Manager, State};

use super::settings::{self, Saved};
use super::{BackupState, Result, busy, changed, open_dir};
use crate::AppState;
use crate::keys;

/// Where the library is held still while a copy is made of it.
const WORK: &str = "backup-work";
/// Said when a backup was stopped, which isn't an error to keep.
const STOPPED: &str = "Stopped.";
/// Tells the screens how putting a copy back is getting on.
pub(super) const RESTORING: &str = "backup-restoring";

/// This computer's backup and its key.
pub(super) fn open_mine(data: &Path, saved: &Saved) -> Result<(Repo, Secret)> {
    let (Some(dir), Some(kept)) = (saved.dir.as_deref(), saved.kept) else {
        return Err("Backup isn't set up on this computer.".into());
    };
    let text = keys::load(data, keys::BACKUP, kept)?;
    let key = copies::key_from_text(&text)
        .ok_or("The backup key on this computer is damaged. Set up backup again.")?;
    let repo = open_dir(dir)?;
    if !repo.fits(&key) {
        return Err(
            "This computer's backup key doesn't open the backup in that folder any more. \
             Set up backup again."
                .into(),
        );
    }
    Ok((repo, key))
}

/// Notices another computer that took over backing this library up,
/// without waiting for the next copy to find out.
pub(super) fn look_at_writer(app: &AppHandle) {
    let state = app.state::<BackupState>();
    let saved = settings::load(&state.data);
    let Some(dir) = saved.dir.as_deref().filter(|_| saved.on) else {
        return;
    };
    let Ok(Ok(writer)) = open_dir(dir).map(|repo| copies::writer(&repo)) else {
        return;
    };
    let me = state.me(&saved);
    let other = writer.filter(|w| w.computer != me.id);
    let Ok(mut held) = state.other_writer.lock() else {
        return;
    };
    let tell = held.is_some() || other.is_some();
    *held = other;
    drop(held);
    if tell {
        changed(app);
    }
}

pub(super) fn is_running(state: &BackupState) -> bool {
    state.running.load(Ordering::Relaxed)
}

/// Makes a copy now, without waiting for it.
pub(super) fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let _ = run(&app);
    });
}

/// Makes a copy. `None` when nothing had changed since the last one.
pub(super) fn run(app: &AppHandle) -> Result<Option<CopyInfo>> {
    let state = app.state::<BackupState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("A backup is already running.".into());
    }
    state.stop.store(false, Ordering::Relaxed);
    let made = make(app, &state);
    if let Ok(mut progress) = state.progress.lock() {
        *progress = None;
    }
    state.running.store(false, Ordering::SeqCst);
    let stopped = matches!(&made, Err(e) if e == STOPPED);
    let _ = settings::change(&state.data, |s| match &made {
        Ok(_) => {
            s.last_ok = Some(Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true));
            s.error = None;
        }
        Err(_) if stopped => {}
        Err(e) => s.error = Some(e.clone()),
    });
    changed(app);
    made
}

fn make(app: &AppHandle, state: &BackupState) -> Result<Option<CopyInfo>> {
    let saved = settings::load(&state.data);
    if !saved.on {
        return Err("Backup is off.".into());
    }
    let (repo, key) = open_mine(&state.data, &saved)?;
    let me = state.me(&saved);
    match copies::writer(&repo).map_err(|e| e.to_string())? {
        Some(writer) if writer.computer != me.id => {
            let name = writer.name.clone();
            if let Ok(mut other) = state.other_writer.lock() {
                *other = Some(writer);
            }
            return Err(format!("{name} backs this library up to the same folder."));
        }
        Some(_) => {}
        None => copies::set_writer(&repo, &me).map_err(|e| e.to_string())?,
    }
    if let Ok(mut other) = state.other_writer.lock() {
        *other = None;
    }
    let cache = state.data.join(copies::CACHE);
    let since = copies::last_copy(&cache, repo.library());
    let snapshot = {
        let library = app.state::<AppState>();
        let store = library.0.lock().map_err(|_| busy())?;
        if store.library_id().map_err(|e| e.to_string())? != repo.library() {
            return Err(
                "The backup in that folder is of another library. Set up backup again.".into(),
            );
        }
        store
            .snapshot(&state.data.join(WORK), saved.models, since.as_deref())
            .map_err(|e| e.to_string())?
    };
    let keys = Keys::new(key);
    let mut told = Instant::now();
    copies::back_up(
        &repo,
        &keys,
        snapshot,
        &me,
        &cache,
        &mut |p| {
            if let Ok(mut progress) = state.progress.lock() {
                *progress = Some(p.clone());
            }
            if told.elapsed() > Duration::from_millis(250) {
                told = Instant::now();
                changed(app);
            }
        },
        &state.stop,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn back_up_now(app: AppHandle) -> Result<Option<CopyInfo>> {
    tauri::async_runtime::spawn_blocking(move || run(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn stop_backup(state: State<'_, BackupState>) {
    state.stop.store(true, Ordering::Relaxed);
}

/// The copies in this computer's backup, newest first.
#[tauri::command]
pub async fn backup_copies(app: AppHandle) -> Result<Vec<CopyInfo>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<BackupState>();
        let saved = settings::load(&state.data);
        let (repo, key) = open_mine(&state.data, &saved)?;
        copies::copies(&repo, &Keys::new(key), &saved.computer).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Puts the library back as copy `id` held it. The library as it is now
/// goes into the backup first, so this can be undone, and MATHOM restarts
/// to swap the copy in.
#[tauri::command]
pub async fn put_back_copy(app: AppHandle, id: String) -> Result<()> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let app = handle;
        run(&app)?;
        let state = app.state::<BackupState>();
        let saved = settings::load(&state.data);
        let (repo, key) = open_mine(&state.data, &saved)?;
        let keys = Keys::new(key);
        let mine = copies::copies(&repo, &keys, &saved.computer)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|c| c.id == id)
            .map(|c| c.mine)
            .ok_or("That copy isn't in the backup any more.")?;
        bring_back(&app, &repo, &keys, &id, !mine)
    })
    .await
    .map_err(|e| e.to_string())??;
    restart(&app)
}

/// Opens copy `id` beside the library, ready for the swap as MATHOM starts.
pub(super) fn bring_back(
    app: &AppHandle,
    repo: &Repo,
    keys: &Keys,
    id: &str,
    new_computer: bool,
) -> Result<()> {
    let state = app.state::<BackupState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("A backup is running. Try again when it's done.".into());
    }
    state.stop.store(false, Ordering::Relaxed);
    let mut told = Instant::now();
    let opened = copies::restore(
        repo,
        keys,
        id,
        &state.data,
        new_computer,
        &mut |p| {
            if told.elapsed() > Duration::from_millis(150) {
                told = Instant::now();
                let _ = app.emit(RESTORING, p.clone());
            }
        },
        &state.stop,
    );
    // Held until MATHOM restarts, so no copy is made in between.
    if opened.is_err() {
        state.running.store(false, Ordering::SeqCst);
    }
    opened.map(|_| ()).map_err(|e| e.to_string())
}

/// Restarts MATHOM, holding the library so nothing changes it on the way.
pub(super) fn restart(app: &AppHandle) -> ! {
    let library = app.state::<AppState>();
    let _held = library.0.lock().unwrap_or_else(|e| e.into_inner());
    app.restart();
}
