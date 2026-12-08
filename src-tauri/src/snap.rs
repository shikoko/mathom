//! Snap Layouts for the drawn maximise button (Windows only).
//!
//! Windows 11 opens its Snap Layouts flyout when the pointer rests on a
//! window's maximise button. It finds that button by asking the window under
//! the pointer what's there (`WM_NCHITTEST`), and only a native window can
//! answer `HTMAXBUTTON`: the page can't. So a small, invisible native window
//! sits exactly over the drawn button and gives that answer. It never paints,
//! so the button shows through, and since it takes the pointer there, it
//! passes hover and clicks back to the page.

use std::mem::size_of;
use std::sync::Mutex;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetStockObject, HBRUSH, NULL_BRUSH};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent,
};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, GetClientRect, HTMAXBUTTON, HWND_TOP, RegisterClassExW,
    SW_HIDE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SetWindowPos, ShowWindow, WINDOW_EX_STYLE,
    WM_DPICHANGED, WM_NCHITTEST, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP, WM_NCMOUSELEAVE, WM_NCMOUSEMOVE,
    WM_SIZE, WNDCLASSEXW, WS_CHILD, WS_CLIPSIBLINGS, WS_VISIBLE,
};
use windows::core::{PCWSTR, w};

use crate::frame::Area;

/// What the page hears about.
pub enum Signal {
    Hover(bool),
    Click,
}

type Listener = Box<dyn Fn(Signal) + Send>;

struct Overlay {
    /// The app window and the stand-in, kept as numbers so they can live in a
    /// static. Both belong to the main thread, which is the only one that
    /// touches them.
    parent: isize,
    hwnd: isize,
    area: Option<Area>,
    hovering: bool,
    pressed: bool,
}

static OVERLAY: Mutex<Option<Overlay>> = Mutex::new(None);
static LISTENER: Mutex<Option<Listener>> = Mutex::new(None);

const SUBCLASS_ID: usize = 0x6d61_7468;

/// Moves the stand-in over `area` of `parent`, creating it the first time, or
/// hides it for `None`. Call on the main thread.
pub fn place(parent: isize, area: Option<Area>, listener: impl Fn(Signal) + Send + 'static) {
    *LISTENER.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(listener));
    let existing = OVERLAY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .filter(|o| o.parent == parent)
        .map(|o| o.area = area)
        .is_some();
    if !existing {
        // Created without holding the lock: Windows calls back into
        // `overlay_proc` while it sets the window up.
        let Some(hwnd) = create(parent) else {
            return;
        };
        *OVERLAY.lock().unwrap_or_else(|e| e.into_inner()) = Some(Overlay {
            parent,
            hwnd,
            area,
            hovering: false,
            pressed: false,
        });
    }
    reposition();
}

fn create(parent: isize) -> Option<isize> {
    // Win32 calls with handles that belong to this thread.
    unsafe {
        let instance = GetModuleHandleW(None).ok()?;
        let class = w!("MathomMaximise");
        let wc = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(overlay_proc),
            hInstance: instance.into(),
            hbrBackground: HBRUSH(GetStockObject(NULL_BRUSH).0),
            lpszClassName: class,
            ..Default::default()
        };
        // Fails harmlessly if the class is already registered.
        RegisterClassExW(&wc);
        let parent = HWND(parent as *mut _);
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class,
            PCWSTR::null(),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
            0,
            0,
            0,
            0,
            Some(parent),
            None,
            Some(instance.into()),
            None,
        )
        .ok()?;
        // Follow the window as it's resized or moved to another screen.
        let _ = SetWindowSubclass(parent, Some(parent_proc), SUBCLASS_ID, 0);
        Some(hwnd.0 as isize)
    }
}

/// Lines the stand-in up with the drawn button for the window's current size
/// and scale.
fn reposition() {
    let Some((parent, hwnd, area)) = OVERLAY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|o| (HWND(o.parent as *mut _), HWND(o.hwnd as *mut _), o.area))
    else {
        return;
    };
    unsafe {
        let Some(area) = area else {
            let _ = ShowWindow(hwnd, SW_HIDE);
            return;
        };
        let mut client = RECT::default();
        if GetClientRect(parent, &mut client).is_err() {
            return;
        }
        let scale = f64::from(GetDpiForWindow(parent).max(96)) / 96.0;
        let px = |css: f64| (css * scale).round() as i32;
        let width = px(area.width).max(1);
        let height = px(area.height).max(1);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOP),
            client.right - px(area.right) - width,
            px(area.top),
            width,
            height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

fn tell(signal: Signal) {
    if let Some(listener) = LISTENER.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        listener(signal);
    }
}

/// Updates the overlay's state and says whether anything changed.
fn update(f: impl FnOnce(&mut Overlay) -> bool) -> bool {
    OVERLAY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .is_some_and(f)
}

unsafe extern "system" fn overlay_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        // The whole point: "this is the maximise button".
        WM_NCHITTEST => return LRESULT(HTMAXBUTTON as isize),
        WM_NCMOUSEMOVE => {
            if update(|o| !std::mem::replace(&mut o.hovering, true)) {
                let mut track = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE | TME_NONCLIENT,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                let _ = unsafe { TrackMouseEvent(&mut track) };
                tell(Signal::Hover(true));
            }
            return LRESULT(0);
        }
        WM_NCMOUSELEAVE => {
            update(|o| {
                o.pressed = false;
                std::mem::replace(&mut o.hovering, false)
            });
            tell(Signal::Hover(false));
            return LRESULT(0);
        }
        // Handled here so Windows doesn't start its own button tracking.
        WM_NCLBUTTONDOWN => {
            update(|o| {
                o.pressed = true;
                true
            });
            return LRESULT(0);
        }
        WM_NCLBUTTONUP => {
            if update(|o| std::mem::replace(&mut o.pressed, false)) {
                tell(Signal::Click);
            }
            return LRESULT(0);
        }
        _ => {}
    }
    unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
}

unsafe extern "system" fn parent_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    let result = unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
    if msg == WM_SIZE || msg == WM_DPICHANGED {
        reposition();
    }
    result
}
