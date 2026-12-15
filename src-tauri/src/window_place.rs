//! Where the window was: its display, its place on it, its size and whether
//! it was maximised, kept between starts (tauri-plugin-window-state).
//! Without it, every start opened the window where the system puts a new one,
//! on the main display, restarting for an update included.
//!
//! The setup that installs an update on Windows reads the same file, to open
//! its own window on the display MATHOM was on (src-tauri/setup/src/window.rs).

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Runtime, WebviewWindow};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

/// What's kept. Not whether it was shown (a window saved hidden would never
/// be shown again), nor its frame (`frame` sets that per system).
const KEPT: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED);

/// The main window's label (tauri.conf.json).
const MAIN: &str = "main";

/// The plugin: it follows the window as it's moved and resized, and saves
/// where it is as MATHOM quits, in the app's settings folder.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_window_state::Builder::default()
        .with_state_flags(KEPT)
        // Put back by `restore`, before the window is first shown.
        .skip_initial_state(MAIN)
        .build()
}

/// Puts the window back where it was, then shows it with `show`: it starts
/// hidden (tauri.conf.json), so it isn't seen on the main display first. If
/// the display it was on isn't connected now, the plugin leaves the place to
/// the system, so it's never off screen.
pub fn restore<R: Runtime>(window: &WebviewWindow<R>, show: bool) {
    if let Err(error) = window.restore_state(KEPT) {
        eprintln!("MATHOM couldn't put its window back where it was: {error}");
    }
    if show {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Saves where the window is now. Installing an update closes MATHOM without
/// the saving it does as it quits (on Windows the installer ends it straight
/// away, elsewhere it restarts), so this comes first.
pub fn save<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = app.save_window_state(KEPT) {
        eprintln!("MATHOM couldn't save where its window is: {error}");
    }
}
