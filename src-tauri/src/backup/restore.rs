//! Bringing a library back from a backup on a computer that doesn't have it
//! yet, like a new one: find the backup in a folder, open it with the
//! passphrase or the recovery key, pick a copy, and MATHOM restarts with it.
//! Backups then carry on from this computer.

use std::path::{Path, PathBuf};

use mathom_core::Secret;
use mathom_core::copies::{self, CopyInfo, Found, Keys, Restored, Unlock};
use tauri::{AppHandle, Manager};

use super::run::{bring_back, restart};
use super::settings;
use super::{BackupState, Result, open_dir, picked_of};
use crate::keys;

/// Swaps in a copy that was put back, before the library opens.
pub fn finish_at_start(data: &Path) -> std::result::Result<Option<Restored>, String> {
    copies::finish_restore(data)
        .map_err(|e| format!("Couldn't finish putting the backup copy back: {e}"))
}

/// The backups in a folder, as far as they show without their key.
#[tauri::command]
pub async fn find_backups(folder: String) -> Result<Vec<Found>> {
    tauri::async_runtime::spawn_blocking(move || {
        let found: Vec<Found> = copies::find(Path::new(&folder))
            .iter()
            .filter_map(|repo| copies::look(repo).ok())
            .collect();
        if found.is_empty() {
            return Err(format!("There's no MATHOM backup in {folder}."));
        }
        Ok(found)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a backup with its passphrase or recovery key, and lists its copies.
#[tauri::command]
pub async fn open_backup(
    app: AppHandle,
    dir: String,
    passphrase: Option<String>,
    recovery_key: Option<String>,
) -> Result<Vec<CopyInfo>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<BackupState>();
        let repo = open_dir(&dir)?;
        let how = match (&passphrase, &recovery_key) {
            (_, Some(recovery)) => Unlock::Recovery(recovery),
            (Some(passphrase), None) => Unlock::Passphrase(passphrase),
            (None, None) => return Err("Type the backup's passphrase.".into()),
        };
        let key = repo.unlock(how).map_err(|e| e.to_string())?;
        let me = settings::load(&state.data).computer;
        let keys = Keys::new(key);
        let list = copies::copies(&repo, &keys, &me).map_err(|e| e.to_string())?;
        if let Ok(mut opened) = state.opened.lock() {
            *opened = Some((repo, keys));
        }
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Brings back copy `id` of the backup opened with `open_backup`, then
/// restarts MATHOM with it. This computer backs it up from then on.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, id: String) -> Result<()> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let app = handle;
        let state = app.state::<BackupState>();
        let (repo, keys) = state
            .opened
            .lock()
            .ok()
            .and_then(|mut o| o.take())
            .ok_or("Open the backup first.")?;
        let saved = settings::load(&state.data);
        let mine = copies::copies(&repo, &keys, &saved.computer)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or("That copy isn't in the backup any more.")?
            .mine;
        bring_back(&app, &repo, &keys, &id, !mine)?;
        // Backups carry on from here, into the same folder.
        let key = Secret::from_bytes(*keys.key().bytes());
        let kept = keys::save(&state.data, keys::BACKUP, &copies::key_to_text(&key))?;
        let me = state.me(&saved);
        copies::set_writer(&repo, &me).map_err(|e| e.to_string())?;
        let dir: PathBuf = repo.dir().to_path_buf();
        settings::change(&state.data, |s| {
            s.on = true;
            s.folder = Some(picked_of(&dir).display().to_string());
            s.dir = Some(dir.display().to_string());
            s.kept = Some(kept);
            s.last_ok = None;
            s.error = None;
        })?;
        copies::forget_cache(&state.data.join(copies::CACHE));
        // Without it, the next copy is made as if it were the first.
        let _ = copies::carry_on_from(&repo, &keys, &id, &state.data);
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;
    restart(&app)
}
