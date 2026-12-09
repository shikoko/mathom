//! The window's own colours, which follow the theme, and theme files.
//!
//! The page draws everything, but the window behind it shows while MATHOM
//! starts and at the edges while it's resized. So the page tells the window
//! its theme's background and whether it's light, and that's kept for the
//! next start, before the page has drawn anything.
//!
//! Themes people make are saved and opened as small JSON files. The dialogs
//! are opened from here, so the page never names a path to write to.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::window::Color;
use tauri::{AppHandle, State, Theme, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

/// Where the window's colours are kept between starts.
pub struct LookFile(pub PathBuf);

impl LookFile {
    pub fn new(data_dir: &Path) -> Self {
        Self(data_dir.join("window-look.json"))
    }

    /// The colours saved by the last run, if any.
    pub fn saved(&self) -> Option<Look> {
        serde_json::from_str(&fs::read_to_string(&self.0).ok()?).ok()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Look {
    pub background: [u8; 3],
    pub light: bool,
}

impl Look {
    pub fn color(&self) -> Color {
        let [r, g, b] = self.background;
        Color(r, g, b, 255)
    }

    pub fn theme(&self) -> Theme {
        if self.light {
            Theme::Light
        } else {
            Theme::Dark
        }
    }

    /// Paints the page in these colours from its first frame, until the
    /// theme's own styles take over (they remove it), so a light theme
    /// doesn't flash dark while MATHOM starts.
    pub fn start_script(&self) -> String {
        let [r, g, b] = self.background;
        let scheme = if self.light { "light" } else { "dark" };
        format!(
            "(() => {{\
               const style = document.createElement('style');\
               style.id = 'mathom-start-look';\
               style.textContent = 'html {{ background: #{r:02x}{g:02x}{b:02x} !important; color-scheme: {scheme} !important; }}';\
               const add = () => (document.head || document.documentElement).append(style);\
               if (document.documentElement) add();\
               else new MutationObserver((_, watch) => {{ if (document.documentElement) {{ watch.disconnect(); add(); }} }}).observe(document, {{ childList: true }});\
             }})();"
        )
    }
}

/// "#rrggbb" as its three channels.
fn parse_hex(hex: &str) -> Option<[u8; 3]> {
    let digits = hex.strip_prefix('#')?;
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |i: usize| u8::from_str_radix(&digits[i..i + 2], 16).ok();
    Some([channel(0)?, channel(2)?, channel(4)?])
}

#[tauri::command]
pub fn set_window_look(
    window: WebviewWindow,
    file: State<'_, LookFile>,
    background: String,
    light: bool,
) -> Result<(), String> {
    let look = Look {
        background: parse_hex(&background).ok_or("The background isn't a #rrggbb colour.")?,
        light,
    };
    window
        .set_background_color(Some(look.color()))
        .map_err(|e| e.to_string())?;
    window
        .set_theme(Some(look.theme()))
        .map_err(|e| e.to_string())?;
    if file.saved() != Some(look) {
        let json = serde_json::to_string(&look).map_err(|e| e.to_string())?;
        fs::write(&file.0, json).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Theme files are a few hundred bytes; anything much bigger isn't one.
const MOST: u64 = 64 * 1024;

/// What a theme file says it is.
const FORMAT: &str = "mathom-theme";

fn is_theme(text: &str) -> bool {
    text.len() as u64 <= MOST
        && serde_json::from_str::<serde_json::Value>(text)
            .ok()
            .and_then(|value| value.get("format")?.as_str().map(|f| f == FORMAT))
            .unwrap_or(false)
}

/// A file name from a theme's name: letters, digits, spaces and dashes.
fn file_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-')
        .collect();
    let clean = clean.trim();
    format!(
        "{}.mathom-theme.json",
        if clean.is_empty() { "Theme" } else { clean }
    )
}

/// Asks where to save a theme and saves it there. False when the user cancels.
#[tauri::command]
pub async fn save_theme_file(app: AppHandle, name: String, text: String) -> Result<bool, String> {
    if !is_theme(&text) {
        return Err("That isn't a MATHOM theme.".into());
    }
    let Some(path) = app
        .dialog()
        .file()
        .add_filter("MATHOM theme", &["json"])
        .set_file_name(file_name(&name))
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| format!("The theme couldn't be saved there: {e}"))?;
    Ok(true)
}

/// Asks for a theme file and reads it. None when the user cancels.
#[tauri::command]
pub async fn open_theme_file(app: AppHandle) -> Result<Option<String>, String> {
    let Some(path) = app
        .dialog()
        .file()
        .add_filter("MATHOM theme", &["json"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MOST {
        return Err("That file is too big to be a MATHOM theme.".into());
    }
    let text =
        fs::read_to_string(&path).map_err(|_| "That file isn't a MATHOM theme.".to_string())?;
    Ok(Some(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_hex_colours() {
        assert_eq!(parse_hex("#0a0c11"), Some([10, 12, 17]));
        assert_eq!(parse_hex("#FFFFFF"), Some([255, 255, 255]));
        assert_eq!(parse_hex("0a0c11"), None);
        assert_eq!(parse_hex("#0a0c1"), None);
        assert_eq!(parse_hex("#0a0c1g"), None);
    }

    #[test]
    fn only_saves_theme_files() {
        assert!(is_theme(
            r##"{"format":"mathom-theme","version":1,"base":{}}"##
        ));
        assert!(!is_theme(r#"{"format":"something-else"}"#));
        assert!(!is_theme("not json"));
        assert!(!is_theme(&format!(
            r#"{{"format":"mathom-theme","x":"{}"}}"#,
            "a".repeat(70_000)
        )));
    }

    #[test]
    fn names_files_safely() {
        assert_eq!(file_name("Paper"), "Paper.mathom-theme.json");
        assert_eq!(file_name("../../etc/x"), "etcx.mathom-theme.json");
        assert_eq!(file_name("  "), "Theme.mathom-theme.json");
    }

    #[test]
    fn paints_the_saved_colours_first() {
        let script = Look {
            background: [242, 239, 10],
            light: true,
        }
        .start_script();
        assert!(script.contains("background: #f2ef0a !important"));
        assert!(script.contains("color-scheme: light"));
        assert!(script.contains("mathom-start-look"));
    }

    #[test]
    fn keeps_the_look_between_starts() {
        let dir = std::env::temp_dir().join(format!("mathom-look-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = LookFile::new(&dir);
        assert_eq!(file.saved(), None);
        let look = Look {
            background: [242, 239, 232],
            light: true,
        };
        fs::write(&file.0, serde_json::to_string(&look).unwrap()).unwrap();
        assert_eq!(file.saved(), Some(look));
        fs::remove_dir_all(&dir).unwrap();
    }
}
