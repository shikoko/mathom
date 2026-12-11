//! AI apps: programs on this computer like Claude, Cursor or VS Code that
//! read the library through `mathom mcp`, MATHOM's MCP server (see the
//! `mathom-mcp` crate). This starts that server, and tells Settings what an
//! AI app needs to start it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use mathom_core::Error;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use crate::AppState;
use crate::commands::with;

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
    fn new(on: bool, data_dir: &Path) -> AiApps {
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
        Ok(AiApps::new(s.shares_with_ai_apps()?, s.data_dir()))
    })
}

#[tauri::command]
pub async fn set_ai_apps(state: State<'_, AppState>, on: bool) -> Result<AiApps, Error> {
    with(&state, |s| {
        s.set_shares_with_ai_apps(on)?;
        Ok(AiApps::new(on, s.data_dir()))
    })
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
        let apps = AiApps::new(true, &usual);
        assert!(apps.env.is_empty());
        assert_eq!(apps.args, ["mcp"]);
        assert!(Path::new(&apps.command).is_absolute());

        let other = AiApps::new(true, Path::new("/somewhere/else"));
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
