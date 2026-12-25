//! New versions of MATHOM, from the project's GitHub releases.
//!
//! The Build workflow attaches a `latest.json` to each release, listing the signed
//! installers. It's read from the latest release's public download address (the updater's
//! endpoint in tauri.conf.json), so no account or token is involved, and nothing about the
//! library is sent. Updates are verified against the public key in tauri.conf.json.
//!
//! An update is downloaded as soon as it's found, and installed only when the person
//! restarts for it, or else when they quit.
//!
//! People who get beta versions read a beta channel's `latest.json` instead: a file on the
//! repository's `updates` branch, which the build of each merge into develop points at its
//! new beta, and the release of a new version points at that version, so it always offers the
//! newest of either (`.github/scripts/beta-channel.sh`). What it offers is checked against
//! the same key. There are two, as a beta comes out for Windows and Linux without waiting for
//! the Mac's build: one offers the newest beta for Windows and Linux, the other the newest
//! that's there for every system, which Macs read. Before there's a beta channel, the stable
//! one is read instead. Turning betas off never goes back: an update is only ever newer than
//! the version running.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::AppState;

/// The beta channel for every system: the newest version, beta or not, that's there for all of
/// them. Macs read it, and so do the copies on Windows and Linux from before they had a channel
/// of their own.
const BETA: &str = "https://raw.githubusercontent.com/shikoko/mathom/updates/beta/latest.json";
/// The beta channel for Windows and Linux: the newest version for them, which may have no Mac
/// app yet.
const BETA_WINDOWS_LINUX: &str =
    "https://raw.githubusercontent.com/shikoko/mathom/updates/beta/windows-linux.json";
/// The newest release's (as in tauri.conf.json).
const STABLE: &str = "https://github.com/shikoko/mathom/releases/latest/download/latest.json";

type Result<T> = std::result::Result<T, String>;

/// Where to look for a newer version (on a Mac, if `mac`): for betas, the system's beta
/// channel, then the ones after it if there's no such channel (the updater reads the first
/// that answers). None: the stable one in tauri.conf.json.
fn endpoints(beta: bool, mac: bool) -> Option<Vec<tauri::Url>> {
    let channels: &[&str] = if mac {
        &[BETA, STABLE]
    } else {
        &[BETA_WINDOWS_LINUX, BETA, STABLE]
    };
    beta.then(|| {
        channels
            .iter()
            .filter_map(|url| tauri::Url::parse(url).ok())
            .collect()
    })
}

/// Whether this copy can install an update. On Linux only an AppImage can (it sets
/// `APPIMAGE` to its own path). A debug build never offers one: it's someone working on
/// MATHOM, whose build would be replaced by a release.
fn can_update() -> bool {
    !cfg!(debug_assertions)
        && (!cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some())
}

/// A newer version that can be installed.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    /// The version running now.
    pub current: String,
    /// The release notes.
    pub notes: Option<String>,
    /// When it was released, like "2026-12-09 12:00:00.0 +00:00:00".
    pub date: Option<String>,
    /// Downloaded (and its signature checked), ready to install.
    pub ready: bool,
}

/// How far the download has got, sent as `update-progress` events.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "UpdateProgress")]
pub struct DownloadProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// The update found by the last check, and its installer once downloaded.
#[derive(Default)]
pub struct Pending(Mutex<Found>);

#[derive(Default)]
struct Found {
    update: Option<Update>,
    installer: Option<Vec<u8>>,
    /// Being installed (a restart, or quitting): not to be installed twice.
    installing: bool,
}

fn found<R: Runtime>(app: &AppHandle<R>) -> std::sync::MutexGuard<'_, Found> {
    app.state::<Pending>()
        .inner()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Whether this copy can be updated at all, for the Settings screen to say so.
#[tauri::command]
pub fn can_update_app() -> bool {
    can_update()
}

/// Look for a newer version (a beta too, if `beta`). Remembers it for [`download_update`];
/// one already downloaded stays ready if it's still the newest.
#[tauri::command]
pub async fn check_for_update(app: AppHandle, beta: bool) -> Result<Option<UpdateInfo>> {
    if !can_update() {
        return Ok(None);
    }
    let mut builder = app.updater_builder().timeout(Duration::from_secs(30));
    if let Some(urls) = endpoints(beta, cfg!(target_os = "macos")) {
        builder = builder.endpoints(urls).map_err(|e| e.to_string())?;
    }
    // On Windows the update is MATHOM's setup (src-tauri/setup), which updates the copy in
    // this folder (just for you, or for everyone on the PC).
    if cfg!(windows)
        && let Some(folder) = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(|folder| folder.display().to_string()))
    {
        builder = builder.installer_arg(format!("\"/INSTALLED={folder}\""));
    }
    let updater = builder.build().map_err(|e| e.to_string())?;
    let update = match updater.check().await {
        Ok(update) => update,
        // No release with a latest.json yet (one built without the signing key has none).
        Err(tauri_plugin_updater::Error::ReleaseNotFound) => None,
        Err(e) => return Err(format!("Couldn't check for updates ({e}).")),
    };
    let mut found = found(&app);
    let same = matches!((&found.update, &update), (Some(before), Some(now)) if before.version == now.version);
    if !same {
        found.installer = None;
    }
    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current: update.current_version.clone(),
        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
        date: update.date.map(|date| date.to_string()),
        ready: same && found.installer.is_some(),
    });
    found.update = update;
    Ok(info)
}

/// Download the update found by [`check_for_update`] and check its signature, without
/// installing it.
#[tauri::command]
pub async fn download_update(app: AppHandle) -> Result<()> {
    let update = {
        let found = found(&app);
        if found.installer.is_some() {
            return Ok(());
        }
        found
            .update
            .clone()
            .ok_or("There's no update to download. Check for updates first.")?
    };
    let mut downloaded = 0u64;
    let progress = app.clone();
    let installer = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress.emit("update-progress", DownloadProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("Couldn't download the update ({e})."))?;
    let mut found = found(&app);
    // Still the update that was asked for (a newer check may have replaced it).
    if found.update.as_ref().map(|now| &now.version) == Some(&update.version) {
        found.installer = Some(installer);
    }
    Ok(())
}

/// Install the downloaded update and restart into it.
#[tauri::command]
pub async fn restart_to_update(app: AppHandle) -> Result<()> {
    let (update, installer) = {
        let mut found = found(&app);
        let (Some(update), Some(installer)) = (found.update.clone(), found.installer.clone())
        else {
            return Err("The update isn't downloaded yet.".into());
        };
        found.installing = true;
        (update, installer)
    };
    // Wait for any change to the library that's under way, and hold it, so the app isn't
    // replaced halfway through one.
    let state = app.state::<AppState>();
    let _library = state.0.lock().unwrap_or_else(|e| e.into_inner());
    // On Windows the installer takes over from here (it closes MATHOM and opens the new
    // version); elsewhere the app is replaced in place, then started again. Either way the
    // new version, and on Windows the setup's window, open where the window is now.
    crate::window_place::save(&app);
    if let Err(e) = update.install(installer) {
        found(&app).installing = false;
        return Err(format!("Couldn't install the update ({e})."));
    }
    app.restart();
}

/// As MATHOM quits: install an update that's downloaded, so the next start is the new
/// version. On Windows the installer runs without starting MATHOM again.
pub fn install_on_quit<R: Runtime>(app: &AppHandle<R>) {
    let (update, installer) = {
        let mut found = found(app);
        if found.installing {
            return;
        }
        let (Some(update), Some(installer)) = (found.update.take(), found.installer.take()) else {
            return;
        };
        found.installing = true;
        (update, installer)
    };
    crate::window_place::save(app);
    let _ = update.restart_after_install(false).install(installer);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn addresses(beta: bool, mac: bool) -> Option<Vec<String>> {
        let urls = endpoints(beta, mac)?;
        Some(urls.iter().map(|url| url.to_string()).collect())
    }

    #[test]
    fn betas_on_a_mac_read_the_channel_that_always_has_the_mac_app() {
        // Never the one for Windows and Linux: a version without a Mac app is an error there.
        assert_eq!(addresses(true, true).unwrap(), [BETA, STABLE]);
    }

    #[test]
    fn betas_on_windows_and_linux_dont_wait_for_the_mac() {
        assert_eq!(
            addresses(true, false).unwrap(),
            [BETA_WINDOWS_LINUX, BETA, STABLE]
        );
    }

    #[test]
    fn without_betas_the_stable_list_in_the_config_is_read() {
        assert_eq!(addresses(false, true), None);
        assert_eq!(addresses(false, false), None);
    }

    #[test]
    fn the_stable_list_is_the_one_in_the_config() {
        let config = include_str!("../tauri.conf.json");
        assert!(config.contains(STABLE));
    }
}
