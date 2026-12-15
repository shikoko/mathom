//! Keeping MATHOM running when its window is closed, so reminders of
//! renewals still come: closing the window hides it (and locks the vault, as
//! quitting does), an icon in the system tray (the menu bar on macOS) brings
//! it back, and the icon's menu quits. Starting MATHOM again brings the window
//! back too, so it's never lost on a desktop that shows no tray icons.
//!
//! Also starting when you sign in, which starts quietly in the tray when
//! MATHOM keeps running, and with its window otherwise.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

/// The tray icon's id.
const TRAY: &str = "mathom";
/// The main window's label (tauri.conf.json).
const MAIN: &str = "main";

/// What MATHOM is started with when you sign in, so it starts in the tray.
pub const HIDDEN: &str = "--hidden";

/// Whether closing the window leaves MATHOM running (the reminder setting
/// `keepRunning`), kept here so closing doesn't wait on the library.
#[derive(Default)]
pub struct KeepRunning(AtomicBool);

/// Whether MATHOM was started for sign-in: started with `HIDDEN`.
pub fn started_hidden() -> bool {
    std::env::args().any(|arg| arg == HIDDEN)
}

/// The plugin that starts MATHOM when you sign in, with `HIDDEN`.
pub fn sign_in_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_autostart::Builder::new().arg(HIDDEN).build()
}

/// Brings the main window back: shown, in front, and not minimised.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Starting MATHOM while it runs brings its window back, unless it's being
/// started for sign-in.
pub fn started_again(app: &AppHandle, args: Vec<String>, _cwd: String) {
    if !args.iter().any(|arg| arg == HIDDEN) {
        show_main(app);
    }
}

/// Turns keeping running on or off: the setting, and the icon in the tray.
pub fn keep_running(app: &AppHandle, on: bool) {
    app.state::<KeepRunning>().0.store(on, Ordering::Relaxed);
    if !on {
        app.remove_tray_by_id(TRAY);
    } else if app.tray_by_id(TRAY).is_none()
        && let Err(error) = add_icon(app)
    {
        eprintln!("MATHOM couldn't put its icon in the tray: {error}");
    }
}

/// Closing the main window while MATHOM keeps running hides it instead.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let app = window.app_handle();
    if window.label() != MAIN || !app.state::<KeepRunning>().0.load(Ordering::Relaxed) {
        return;
    }
    api.prevent_close();
    crate::window_place::save(app);
    // Closed is closed: the vault locks as it does when MATHOM quits.
    crate::vault::lock(app);
    let _ = window.hide();
}

fn add_icon(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open MATHOM", true, None::<&str>)?;
    let renewals = MenuItem::with_id(app, "renewals", "Renewals", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit MATHOM", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &renewals, &line, &quit])?;
    // A menu bar icon opens its menu on a click; a tray icon opens the window,
    // and its menu on a right click.
    let builder = TrayIconBuilder::with_id(TRAY)
        .tooltip("MATHOM")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "renewals" => {
                show_main(app);
                let _ = app.emit("open-renewals", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if !cfg!(target_os = "macos")
                && let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
            {
                show_main(tray.app_handle());
            }
        });
    with_icon(app, builder).build(app)?;
    Ok(())
}

/// The app icon, as Windows and Linux show in the tray.
#[cfg(not(target_os = "macos"))]
fn with_icon(app: &AppHandle, builder: TrayIconBuilder<tauri::Wry>) -> TrayIconBuilder<tauri::Wry> {
    match app.default_window_icon() {
        Some(icon) => builder.icon(icon.clone()),
        None => builder,
    }
}

/// In the menu bar, the app icon's M and cursor in the menu bar's own colour
/// (a template image): the M's lights apart, the cursor one block.
#[cfg(target_os = "macos")]
fn with_icon(
    _app: &AppHandle,
    builder: TrayIconBuilder<tauri::Wry>,
) -> TrayIconBuilder<tauri::Wry> {
    builder.icon_templated(menu_bar_icon())
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn menu_bar_icon() -> tauri::image::Image<'static> {
    const M: [&str; 7] = [
        "10001", "11011", "10101", "10101", "10001", "10001", "10001",
    ];
    // Lights of 4 pixels with 1 between, 10 across (M, a gap, a 4-wide
    // cursor) and 7 down: 49 by 34, shown 18 points high.
    const CELL: u32 = 4;
    const PITCH: u32 = CELL + 1;
    let (width, height) = (10 * PITCH - 1, 7 * PITCH - 1);
    let mut rgba = vec![0u8; (width * height * 4) as usize];
    let mut fill = |x0: u32, y0: u32, w: u32, h: u32| {
        for y in y0..y0 + h {
            for x in x0..x0 + w {
                rgba[((y * width + x) * 4 + 3) as usize] = 255;
            }
        }
    };
    for (row, line) in M.iter().enumerate() {
        for (col, lit) in line.chars().enumerate() {
            if lit == '1' {
                fill(col as u32 * PITCH, row as u32 * PITCH, CELL, CELL);
            }
        }
    }
    fill(6 * PITCH, 0, 4 * PITCH - 1, height);
    tauri::image::Image::new_owned(rgba, width, height)
}

/// Whether MATHOM starts when you sign in.
#[tauri::command]
pub async fn start_at_sign_in(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("Couldn't tell whether MATHOM starts when you sign in: {e}"))
}

/// Starts MATHOM when you sign in, or stops it. Says whether it now does.
#[tauri::command]
pub async fn set_start_at_sign_in(app: AppHandle, on: bool) -> Result<bool, String> {
    let launch = app.autolaunch();
    let done = if on {
        launch.enable()
    } else {
        launch.disable()
    };
    done.map_err(|e| format!("Couldn't change whether MATHOM starts when you sign in: {e}"))?;
    launch.is_enabled().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menu_bar_icon_is_the_m_and_the_cursor() {
        let icon = menu_bar_icon();
        assert_eq!((icon.width(), icon.height()), (49, 34));
        let lit = |x: u32, y: u32| icon.rgba()[((y * icon.width() + x) * 4 + 3) as usize] == 255;
        // The M's top corners, the gap between lights, the blank column and the cursor.
        assert!(lit(0, 0) && lit(20, 0));
        assert!(!lit(4, 0) && !lit(5, 0));
        assert!(!lit(27, 10));
        assert!(lit(30, 0) && lit(48, 33));
    }
}
