//! The window frame. Mathom draws its own title bar so the house can fill the
//! window:
//!
//! - Windows: no system frame. The top bar is the drag area and has its own
//!   minimise, maximise and close buttons. Windows 11 still adds the shadow
//!   and rounded corners.
//! - macOS: the title bar is see-through and the traffic lights sit in the
//!   top bar (set in `tauri.conf.json`, which other systems ignore).
//! - Linux: the system frame stays, since desktops differ too much.

use tauri::{App, WebviewWindowBuilder};

/// Opens the main window from its entry in `tauri.conf.json`, which isn't
/// created on its own so the frame can be set per system first.
pub fn open_main(app: &App) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .expect("tauri.conf.json defines the main window");
    let builder = WebviewWindowBuilder::from_config(app, &config)?;
    #[cfg(windows)]
    let builder = builder.decorations(false);
    builder.build()?;
    Ok(())
}
