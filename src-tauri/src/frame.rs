//! The window frame. Mathom draws its own title bar so the house can fill the
//! window:
//!
//! - Windows: no system frame. The top bar is the drag area and has its own
//!   minimise, maximise and close buttons. Windows 11 still adds the shadow
//!   and rounded corners, and `snap` brings back Snap Layouts.
//! - macOS: the title bar is see-through and the traffic lights sit in the
//!   top bar (set in `tauri.conf.json`, which other systems ignore).
//! - Linux: the system frame stays, since desktops differ too much.

use serde::Deserialize;
#[cfg(windows)]
use tauri::Emitter;
use tauri::{App, WebviewWindow, WebviewWindowBuilder};

/// Opens the main window from its entry in `tauri.conf.json`, which isn't
/// created on its own so the frame can be set per system first, in the
/// colours of the theme it last had. It starts hidden, and shows once it's
/// back where it was (`window_place`), unless `show` is false: MATHOM started
/// for sign-in stays in the tray (`tray`).
pub fn open_main(app: &App, look: Option<crate::look::Look>, show: bool) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .expect("tauri.conf.json defines the main window");
    let mut builder = WebviewWindowBuilder::from_config(app, &config)?;
    if let Some(look) = look {
        builder = builder
            .background_color(look.color())
            .theme(Some(look.theme()))
            .initialization_script(look.start_script());
    }
    #[cfg(windows)]
    let builder = builder.decorations(false);
    let window = builder.build()?;
    crate::window_place::restore(&window, show);
    Ok(())
}

/// Where the drawn maximise button is, in CSS pixels, measured from the
/// window's top right corner so it stays put while the window is resized.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, ts_rs::TS)]
#[ts(rename = "MaximiseArea")]
pub struct Area {
    pub right: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// Puts the native stand-in over the drawn maximise button, or takes it away
/// with `None`. It only does something on Windows. Hover and clicks come back
/// to the page as `maximise-hover` (true or false) and `maximise-click`.
#[tauri::command]
pub fn place_maximise(window: WebviewWindow, area: Option<Area>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        let events = window.clone();
        window
            .run_on_main_thread(move || {
                crate::snap::place(hwnd, area, move |signal| {
                    let _ = match signal {
                        crate::snap::Signal::Hover(on) => events.emit("maximise-hover", on),
                        crate::snap::Signal::Click => events.emit("maximise-click", ()),
                    };
                });
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = (window, area);
    }
    Ok(())
}
