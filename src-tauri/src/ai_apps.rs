//! AI apps: programs on this computer like Claude, Cursor or VS Code that
//! read the library through `mathom mcp`, MATHOM's MCP server (see the
//! `mathom-mcp` crate), and change it once Changes is on. This starts that
//! server, tells Settings what an AI app needs to start it, and lets the
//! window know when an app has changed something.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

use mathom_core::{AiChange, BatchUndone, Error};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

use crate::AppState;
use crate::commands::{today, with};

/// Sent to the window when another program, like an AI app through `mathom
/// mcp`, has changed the library, so what's on screen loads again.
pub const LIBRARY_CHANGED: &str = "library-changed";

/// How often to look for changes made outside the app.
const LOOK_EVERY: Duration = Duration::from_millis(1500);

/// The app's identifier, which names its data folder. It's the one in
/// `tauri.conf.json`, as a test checks.
pub const IDENTIFIER: &str = "io.github.shikoko.mathom";

/// The folder the library is in when nothing says otherwise: the app's data
/// folder, as Tauri names it, with a separate `dev` folder for debug builds
/// so development never touches real data.
pub fn default_data_dir() -> Option<PathBuf> {
    let base = dirs::data_dir()?.join(IDENTIFIER);
    Some(if cfg!(debug_assertions) {
        base.join("dev")
    } else {
        base
    })
}

/// `MATHOM_DATA_DIR` wins; otherwise [`default_data_dir`]. The app and
/// `mathom mcp` both find the library this way.
pub fn data_dir() -> Option<PathBuf> {
    match std::env::var_os("MATHOM_DATA_DIR") {
        Some(dir) => Some(PathBuf::from(dir)),
        None => default_data_dir(),
    }
}

/// `mathom mcp`: answers an AI app on standard input and output until it
/// hangs up. Messages for people go to standard error, which AI apps keep
/// in their logs.
pub fn serve() -> ExitCode {
    let Some(dir) = data_dir() else {
        eprintln!("MATHOM couldn't find this computer's data folder.");
        return ExitCode::FAILURE;
    };
    match mathom_mcp::serve_stdio(dir) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("MATHOM stopped answering the AI app: {error}");
            ExitCode::FAILURE
        }
    }
}

/// What Settings shows about AI apps.
#[derive(Serialize, Debug, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiApps {
    /// Whether they may read the library.
    pub on: bool,
    /// Whether they may change it too: add things, move them, fix their
    /// details and add renewals.
    pub changes: bool,
    /// The program an AI app starts, and what it passes it.
    pub command: String,
    pub args: Vec<String>,
    /// Set only when the library isn't in the usual folder, so the server
    /// finds the one this copy of MATHOM has open.
    pub env: BTreeMap<String, String>,
    /// Why the command may stop working, when it might.
    pub warning: Option<String>,
}

impl AiApps {
    fn new(on: bool, changes: bool, data_dir: &Path) -> AiApps {
        let program = program();
        let mut env = BTreeMap::new();
        if default_data_dir().as_deref() != Some(data_dir) {
            env.insert(
                "MATHOM_DATA_DIR".to_string(),
                data_dir.to_string_lossy().into_owned(),
            );
        }
        AiApps {
            on,
            changes,
            warning: warning(&program),
            command: program.to_string_lossy().into_owned(),
            args: vec!["mcp".to_string()],
            env,
        }
    }
}

/// This program. An AppImage runs from a folder that changes every time it
/// starts, so it's the AppImage itself.
fn program() -> PathBuf {
    std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .unwrap_or_else(|| PathBuf::from("mathom"))
}

fn warning(program: &Path) -> Option<String> {
    // macOS runs an app opened straight from Downloads or a disk image from a
    // temporary copy, which is gone after a restart.
    program
        .to_string_lossy()
        .contains("/AppTranslocation/")
        .then(|| {
            "macOS is running MATHOM from a temporary copy. Move MATHOM to your Applications \
             folder and open it from there first, so AI apps can find it."
                .to_string()
        })
}

#[tauri::command]
pub async fn ai_apps(state: State<'_, AppState>) -> Result<AiApps, Error> {
    with(&state, |s| {
        Ok(AiApps::new(
            s.shares_with_ai_apps()?,
            s.lets_ai_apps_change()?,
            s.data_dir(),
        ))
    })
}

#[tauri::command]
pub async fn set_ai_apps(state: State<'_, AppState>, on: bool) -> Result<AiApps, Error> {
    with(&state, |s| {
        s.set_shares_with_ai_apps(on)?;
        Ok(AiApps::new(on, s.lets_ai_apps_change()?, s.data_dir()))
    })
}

#[tauri::command]
pub async fn set_ai_changes(state: State<'_, AppState>, on: bool) -> Result<AiApps, Error> {
    with(&state, |s| {
        s.set_lets_ai_apps_change(on)?;
        Ok(AiApps::new(s.shares_with_ai_apps()?, on, s.data_dir()))
    })
}

/// What AI apps changed in the last 30 days, newest first. Older changes
/// are forgotten on the way, and can't be undone after.
#[tauri::command]
pub async fn ai_changes(state: State<'_, AppState>) -> Result<Vec<AiChange>, Error> {
    with(&state, |s| {
        s.forget_old_ai_changes(today())?;
        s.ai_changes(today())
    })
}

#[tauri::command]
pub async fn undo_ai_change(state: State<'_, AppState>, id: String) -> Result<AiChange, Error> {
    with(&state, |s| s.undo_ai_change(&id))
}

#[tauri::command]
pub async fn undo_ai_batch(
    state: State<'_, AppState>,
    batch: String,
) -> Result<BatchUndone, Error> {
    with(&state, |s| s.undo_ai_batch(&batch))
}

/// Looks now and then for changes another program made to the library, and
/// tells the window when there are some. The app's own changes don't count.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut seen = None;
        loop {
            std::thread::sleep(LOOK_EVERY);
            let state = app.state::<AppState>();
            // Busy with something of its own: look next time.
            let Ok(store) = state.0.try_lock() else {
                continue;
            };
            let Ok(version) = store.data_version() else {
                continue;
            };
            drop(store);
            if seen.is_some_and(|seen| seen != version) {
                let _ = app.emit(LIBRARY_CHANGED, ());
            }
            seen = Some(version);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_identifier_is_the_apps() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], IDENTIFIER);
    }

    #[test]
    fn the_usual_library_needs_no_setting() {
        let usual = default_data_dir().unwrap();
        let apps = AiApps::new(true, false, &usual);
        assert!(apps.env.is_empty());
        assert_eq!(apps.args, ["mcp"]);
        assert!(Path::new(&apps.command).is_absolute());

        let other = AiApps::new(true, false, Path::new("/somewhere/else"));
        assert_eq!(other.env["MATHOM_DATA_DIR"], "/somewhere/else");
    }

    #[test]
    fn warns_about_a_translocated_mac_app() {
        assert!(
            warning(Path::new(
                "/private/var/folders/x/AppTranslocation/1234/d/Mathom.app/Contents/MacOS/mathom"
            ))
            .is_some()
        );
        assert!(warning(Path::new("/Applications/Mathom.app/Contents/MacOS/mathom")).is_none());
    }
}
