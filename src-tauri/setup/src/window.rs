//! The setup's window, in the app's style. An update's window opens on the display MATHOM's
//! window was on, not the main one: MATHOM saves where its window is just before an update
//! installs (src-tauri/src/window_place.rs), and the setup reads that here.

use tauri::{
    App, AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::{APP_ID, Launch, record};

/// The window's size, in logical pixels.
const SIZE: (f64, f64) = (720.0, 480.0);

/// Opens the window, for what the setup was started to do.
pub fn open(app: &App) -> tauri::Result<()> {
    let launch = app.state::<Launch>();
    let title = if launch.uninstall.is_some() {
        "Uninstall MATHOM"
    } else if launch.update {
        "Updating MATHOM"
    } else {
        "Install MATHOM"
    };
    let window = WebviewWindowBuilder::new(app, "setup", WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(SIZE.0, SIZE.1)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .theme(Some(tauri::Theme::Dark))
        // The Ion theme's window colour (src/themes.css), so nothing flashes.
        .background_color(tauri::window::Color(10, 12, 17, 255))
        // The window's browser data goes to a temporary folder, not next to the app's.
        .data_directory(std::env::temp_dir().join("mathom-setup"))
        // Shown once it's in place, so it isn't seen moving.
        .visible(false)
        // An update's window is only there for the few seconds the update takes, and it
        // starts as MATHOM closes, when Windows may leave a program started in the
        // background behind the window in front: it stays on top.
        .always_on_top(launch.update)
        .build()?;
    if launch.update {
        place_for_update(&window);
    }
    window.show()?;
    if launch.update {
        let _ = window.set_focus();
    }
    Ok(())
}

/// Puts an update's window in the middle of the display MATHOM's window was on, and notes
/// where it went. Without that, it stays in the middle of the main display.
fn place_for_update(window: &WebviewWindow) {
    let Some(point) = app_window_middle(window.app_handle()) else {
        record::note(
            "where MATHOM was isn't saved: the window stays in the middle of the main display",
        );
        return;
    };
    match center_on_display(window, point) {
        Ok(Some(place)) => {
            record::note(&format!(
                "MATHOM was at {point:?}: the window goes to {place:?}"
            ));
        }
        Ok(None) => record::note(&format!(
            "MATHOM was at {point:?}, on no display there is now: the window stays in the \
             middle of the main one"
        )),
        Err(error) => record::note(&format!("couldn't place the window: {error}")),
    }
}

/// The middle of MATHOM's window, in physical pixels, from where it saves its place
/// (tauri-plugin-window-state, in its settings folder).
fn app_window_middle(app: &AppHandle) -> Option<(i32, i32)> {
    let file = app
        .path()
        .config_dir()
        .ok()?
        .join(APP_ID)
        .join(".window-state.json");
    window_middle(&std::fs::read_to_string(file).ok()?)
}

/// The middle of the main window in the plugin's saved state: its outer place, and its
/// size. A maximised window's place is its display's corner, and its size the one it goes
/// back to, so the middle is on that display too.
fn window_middle(saved: &str) -> Option<(i32, i32)> {
    let saved: serde_json::Value = serde_json::from_str(saved).ok()?;
    let main = saved.get("main")?;
    let number = |key: &str| main.get(key).and_then(serde_json::Value::as_i64);
    let x = number("x")? + number("width")? / 2;
    let y = number("y")? + number("height")? / 2;
    Some((i32::try_from(x).ok()?, i32::try_from(y).ok()?))
}

/// Puts the window in the middle of the display that has `point` on it: where it went, or
/// None when no display has that point now.
fn center_on_display(
    window: &WebviewWindow,
    point: (i32, i32),
) -> tauri::Result<Option<(i32, i32)>> {
    let displays: Vec<Display> = window
        .available_monitors()?
        .iter()
        .map(|display| Display {
            x: display.position().x,
            y: display.position().y,
            width: display.size().width,
            height: display.size().height,
            scale: display.scale_factor(),
        })
        .collect();
    let place = middle_of_display(&displays, point);
    if let Some((x, y)) = place {
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(place)
}

/// A display: its place and size in physical pixels, and its scale.
#[derive(Debug, Clone, Copy)]
struct Display {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

/// Where the window goes to be in the middle of the display that has `point` on it, or None
/// when no display has it (the one it was on isn't connected now). The window's size there
/// is its size in logical pixels (`SIZE`) at that display's scale, which it takes on as it
/// moves there; a hidden window's own measurements aren't reliable everywhere.
fn middle_of_display(displays: &[Display], (x, y): (i32, i32)) -> Option<(i32, i32)> {
    let display = displays.iter().find(|display| {
        i64::from(x) >= i64::from(display.x)
            && i64::from(y) >= i64::from(display.y)
            && i64::from(x) < i64::from(display.x) + i64::from(display.width)
            && i64::from(y) < i64::from(display.y) + i64::from(display.height)
    })?;
    let middle = |start: i32, space: u32, length: f64| {
        start
            + ((f64::from(space) - length * display.scale) / 2.0)
                .max(0.0)
                .round() as i32
    };
    Some((
        middle(display.x, display.width, SIZE.0),
        middle(display.y, display.height, SIZE.1),
    ))
}

#[cfg(test)]
mod tests {
    use super::{Display, middle_of_display, window_middle};

    #[test]
    fn an_update_opens_on_the_display_mathom_was_on() {
        let display = |x, y, width, height, scale| Display {
            x,
            y,
            width,
            height,
            scale,
        };
        // The main display, a second one to its right, and a third to the left of the main
        // one (negative places), at 150%.
        let displays = [
            display(0, 0, 1920, 1080, 1.0),
            display(1920, 0, 2560, 1440, 1.0),
            display(-2880, 0, 2880, 1620, 1.5),
        ];
        // Window size 720×480: in the middle of each display.
        assert_eq!(
            middle_of_display(&displays, (2500, 700)),
            Some((1920 + 920, 480))
        );
        assert_eq!(middle_of_display(&displays, (100, 100)), Some((600, 300)));
        // At 150% it's 1080×720.
        assert_eq!(
            middle_of_display(&displays, (-100, 50)),
            Some((-2880 + 900, 450))
        );
        // On a display that isn't connected now: left where the system puts it.
        assert_eq!(middle_of_display(&displays, (9000, 100)), None);
        assert_eq!(middle_of_display(&[], (100, 100)), None);
        // A display smaller than the window: from its corner.
        assert_eq!(
            middle_of_display(&[display(0, 0, 640, 400, 1.0)], (10, 10)),
            Some((0, 0))
        );
    }

    #[test]
    fn reads_where_mathoms_window_was() {
        // As tauri-plugin-window-state writes it, on a second display to the left.
        let saved = r#"{"main":{"width":1280,"height":840,"x":-2000,"y":120,"prev_x":-2000,"prev_y":120,"maximized":false,"visible":true,"decorated":true,"fullscreen":false}}"#;
        assert_eq!(window_middle(saved), Some((-1360, 540)));
        // Maximised on a display to the right: its corner (Windows puts it a few pixels
        // past), with the size it goes back to.
        let saved = r#"{"main":{"width":1280,"height":840,"x":1912,"y":-8,"prev_x":2200,"prev_y":200,"maximized":true}}"#;
        assert_eq!(window_middle(saved), Some((2552, 412)));
        assert_eq!(window_middle(r#"{"other":{"x":0}}"#), None);
        assert_eq!(window_middle(""), None);
    }
}
