//! MATHOM's setup for Windows: a small window in the app's own style, around the NSIS
//! installers Tauri builds for the app. It installs MATHOM just for you (no administrator
//! needed) or, from Custom install, for everyone on the PC (Windows asks for an
//! administrator), in the folder chosen. The installers run silently (`/S`), so what they do
//! stays theirs: the uninstall entry, the folder remembered. They're run with `/NS`, as the
//! desktop shortcut is the setup's to offer; the Start menu shortcut, which `/NS` skips, is
//! made by MATHOM's addition to them (`windows/hooks.nsh`).
//!
//! It's also what the automatic updates download and run (Tauri's updater starts it with
//! `/UPDATE`). It updates the MATHOM that started it, showing its own window when MATHOM is
//! restarted for the update, and nothing when the update is installed as MATHOM quits.
//!
//! Started with `/S`, it installs without a window (`/ALLUSERS` for everyone, from an
//! administrator's prompt), for IT departments' tools. Without WebView2 (which only very old
//! Windows 10 lacks), it runs the installer with its own pages.
//!
//! The same program, built without the installers, is MATHOM's uninstall window: it's
//! installed beside the app as `mathom-uninstall.exe`, and the uninstall entry points to it
//! (see `windows/hooks.nsh`). It runs the installer's own `uninstall.exe` silently, and can
//! delete the library too.
//!
//! The way it works is shikoko/tributary's setup, which it's ported from.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod record;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

/// The window's size, in logical pixels.
const SIZE: (f64, f64) = (720.0, 480.0);

/// MATHOM's identifier: its library and the window's data are in folders by this name.
#[cfg_attr(not(windows), allow(dead_code))]
const APP_ID: &str = "io.github.shikoko.mathom";

/// The version being installed (the Build workflow sets it).
const VERSION: &str = match option_env!("MATHOM_VERSION") {
    Some(version) => version,
    None => "dev",
};

/// Tauri's installer for the app, installing just for you (see build.rs).
#[cfg(has_installer)]
const JUST_ME: &[u8] = include_bytes!(env!("MATHOM_INSTALLER"));
#[cfg(not(has_installer))]
const JUST_ME: &[u8] = &[];

/// The same, installing for everyone on the PC.
#[cfg(has_installer_all)]
const EVERYONE: &[u8] = include_bytes!(env!("MATHOM_INSTALLER_ALL"));
#[cfg(not(has_installer_all))]
const EVERYONE: &[u8] = &[];

/// How the setup was started: its command line, sorted out.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Launch {
    /// The updater started it (`/UPDATE`).
    update: bool,
    /// MATHOM opens again afterwards (`/R`: the person restarted for the update).
    restart: bool,
    /// No window (`/S`).
    silent: bool,
    /// For everyone on the PC (`/ALLUSERS`).
    everyone: bool,
    /// The folder of the MATHOM being updated (`/INSTALLED=…`, which MATHOM adds).
    installed: Option<String>,
    /// What goes on to the installer as it came: `/UPDATE`, `/R`, `/ARGS …`, `/NS`, `/D=…`.
    pass_on: Vec<String>,
    /// The uninstall window, for the MATHOM in this folder (`/UNINSTALL=…`).
    uninstall: Option<String>,
}

fn parse(args: impl IntoIterator<Item = String>) -> Launch {
    let mut launch = Launch::default();
    for arg in args {
        let upper = arg.to_ascii_uppercase();
        match upper.as_str() {
            // Passive or silent, the installer runs silently: the setup shows its own window.
            "/P" => continue,
            "/S" => {
                launch.silent = true;
                continue;
            }
            "/ALLUSERS" => {
                launch.everyone = true;
                continue;
            }
            "/UPDATE" => launch.update = true,
            "/R" => launch.restart = true,
            _ => {}
        }
        if upper.starts_with("/INSTALLED=") {
            launch.installed = Some(arg["/INSTALLED=".len()..].trim_matches('"').to_string());
            continue;
        }
        if upper.starts_with("/UNINSTALL=") {
            launch.uninstall = Some(arg["/UNINSTALL=".len()..].trim_matches('"').to_string());
            continue;
        }
        launch.pass_on.push(arg);
    }
    launch
}

/// The installer's arguments: silently, then what came for it, with `/D=` last (NSIS reads
/// it only there).
fn installer_args(pass_on: &[String]) -> Vec<String> {
    let (folder, others): (Vec<&String>, Vec<&String>) = pass_on
        .iter()
        .partition(|arg| arg.to_ascii_uppercase().starts_with("/D="));
    std::iter::once("/S".to_string())
        .chain(others.into_iter().cloned())
        .chain(folder.into_iter().last().cloned())
        .collect()
}

/// The installer's arguments for an update: what came for it, and the folder of the MATHOM
/// being updated, unless a folder came. Without one, the installer would look for its folder
/// under the publisher's name in the registry, and install into the default folder if it
/// isn't there, instead of where MATHOM is.
fn update_args(pass_on: &[String], installed: Option<&Installed>) -> Vec<String> {
    let mut args = pass_on.to_vec();
    if let Some(install) = installed
        && !args
            .iter()
            .any(|arg| arg.to_ascii_uppercase().starts_with("/D="))
    {
        args.push(format!("/D={}", install.folder));
    }
    installer_args(&args)
}

/// A MATHOM that's installed, and for whom.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Installed {
    folder: String,
    version: Option<String>,
    everyone: bool,
}

/// The library of the person running the setup: its folder, and its size on disk.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Library {
    folder: String,
    size: u64,
}

/// Same folder, written either way.
fn same_folder(a: &str, b: &str) -> bool {
    let clean = |path: &str| path.trim().trim_end_matches(['\\', '/']).to_lowercase();
    clean(a) == clean(b)
}

/// Which installed MATHOM an update is for: the one in the folder MATHOM gave, or the one
/// installed just for you, or the one for everyone.
fn target(installs: &[Installed], folder: Option<&str>) -> Option<Installed> {
    folder
        .and_then(|folder| {
            installs
                .iter()
                .find(|install| same_folder(&install.folder, folder))
        })
        .or_else(|| installs.first())
        .cloned()
}

/// How much is in a folder and everything in it, in bytes.
fn folder_size(folder: &std::path::Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => folder_size(&entry.path()),
            Ok(kind) if kind.is_file() => entry.metadata().map_or(0, |meta| meta.len()),
            _ => 0,
        })
        .sum()
}

/// What the window starts from.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    version: &'static str,
    /// Where it installs just for you, and for everyone, unless another folder is chosen.
    just_me_folder: String,
    everyone_folder: String,
    /// The setup can install for everyone too.
    can_install_for_everyone: bool,
    /// MATHOM is installed already: it's updated where it is.
    installed: Option<Installed>,
    /// Started by the updater, with a window (MATHOM is restarted for the update).
    update: bool,
    /// The uninstall window.
    uninstall: bool,
    /// The uninstall window: the library it can delete, if there is one.
    library: Option<Library>,
    /// How big the installer is, to pace the progress.
    size: usize,
}

/// Whether MATHOM can be installed in a folder.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderCheck {
    ok: bool,
    /// "admin" when only an administrator can write there, or what else is wrong.
    problem: Option<String>,
}

#[tauri::command]
fn info(launch: State<Launch>) -> Info {
    let installs = platform::installs();
    let installed = if launch.update {
        target(&installs, launch.installed.as_deref())
    } else if let Some(folder) = &launch.uninstall {
        target(&installs, Some(folder))
    } else {
        installs.first().cloned()
    };
    let library = launch
        .uninstall
        .as_ref()
        .and_then(|_| platform::library_folder())
        .filter(|folder| folder.is_dir())
        .map(|folder| Library {
            size: folder_size(&folder),
            folder: folder.display().to_string(),
        });
    Info {
        version: VERSION,
        just_me_folder: platform::default_folder(false),
        everyone_folder: platform::default_folder(true),
        can_install_for_everyone: !EVERYONE.is_empty(),
        size: if installed.as_ref().is_some_and(|i| i.everyone) {
            EVERYONE.len()
        } else {
            JUST_ME.len()
        },
        installed,
        update: launch.update,
        uninstall: launch.uninstall.is_some(),
        library,
    }
}

/// MATHOM can go in `folder`: for everyone, the folder is on a drive that's there (an
/// administrator writes it); just for you, the nearest folder of it that exists takes a new
/// file. Nothing is left behind (no folder is made just to check).
#[tauri::command]
fn check_folder(folder: String, everyone: bool) -> FolderCheck {
    let mut existing = std::path::PathBuf::from(&folder);
    while !existing.is_dir() {
        if !existing.pop() {
            return FolderCheck {
                ok: false,
                problem: Some("That folder isn't on a drive this PC can reach.".into()),
            };
        }
    }
    if everyone {
        return FolderCheck {
            ok: true,
            problem: None,
        };
    }
    let probe = existing.join(format!(".mathom-setup-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            FolderCheck {
                ok: true,
                problem: None,
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => FolderCheck {
            ok: false,
            problem: Some("admin".into()),
        },
        Err(e) => FolderCheck {
            ok: false,
            problem: Some(format!("MATHOM can't be installed there ({e}).")),
        },
    }
}

/// Windows' folder picker. A folder that isn't called Mathom gets one inside it, as
/// installers do, so MATHOM's files don't mix with others.
#[tauri::command]
async fn choose_folder(app: AppHandle, current: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let start = std::path::PathBuf::from(&current);
    let start = start.parent().unwrap_or(&start).to_path_buf();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose where to install MATHOM")
            .set_directory(start)
            .blocking_pick_folder()
    })
    .await
    .ok()??;
    let folder = picked.into_path().ok()?;
    let named = folder
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case(platform::FOLDER));
    Some(
        if named {
            folder
        } else {
            folder.join(platform::FOLDER)
        }
        .display()
        .to_string(),
    )
}

/// MATHOM is open (installing would have to close it).
#[tauri::command]
fn running() -> bool {
    platform::running()
}

/// Install into `folder`, just for you or for everyone.
#[tauri::command]
async fn install(folder: String, everyone: bool) -> Result<(), String> {
    if (if everyone { EVERYONE } else { JUST_ME }).is_empty() {
        return Err("This setup was built without MATHOM inside it.".into());
    }
    let start = std::time::Instant::now();
    let args = installer_args(&["/NS".to_string(), format!("/D={folder}")]);
    let result = tauri::async_runtime::spawn_blocking(move || {
        platform::run_installer(everyone, &args, true)
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|result| result);
    let whom = if everyone {
        "for everyone"
    } else {
        "just for you"
    };
    match &result {
        Ok(()) => record::note(&format!(
            "installed {whom} in {:.1}s",
            start.elapsed().as_secs_f64()
        )),
        Err(error) => record::note(&format!("couldn't install {whom}: {error}")),
    }
    result
}

/// Started by the updater: update the MATHOM it's for, and close (the installer opens MATHOM
/// again).
#[tauri::command]
async fn update(app: AppHandle, launch: State<'_, Launch>) -> Result<(), String> {
    let launch = launch.inner().clone();
    let start = std::time::Instant::now();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let install = target(&platform::installs(), launch.installed.as_deref());
        let everyone = install.as_ref().is_some_and(|install| install.everyone);
        platform::run_installer(
            everyone,
            &update_args(&launch.pass_on, install.as_ref()),
            true,
        )
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|result| result);
    match &result {
        Ok(()) => record::note(&format!("updated in {:.1}s", start.elapsed().as_secs_f64())),
        Err(error) => record::note(&format!(
            "couldn't update after {:.1}s: {error}",
            start.elapsed().as_secs_f64()
        )),
    }
    result?;
    app.exit(0);
    Ok(())
}

/// Uninstall the MATHOM this window is for, and delete the library too with
/// `remove_library`.
#[tauri::command]
async fn uninstall(launch: State<'_, Launch>, remove_library: bool) -> Result<(), String> {
    let folder = launch
        .uninstall
        .clone()
        .ok_or("This isn't the uninstall window.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let installed = target(&platform::installs(), Some(&folder));
        let everyone = installed.as_ref().is_some_and(|install| install.everyone);
        if let Err(error) = platform::uninstall(&folder, everyone) {
            record::note(&format!("couldn't uninstall: {error}"));
            return Err(error);
        }
        record::note(if remove_library {
            "uninstalled, deleting the library"
        } else {
            "uninstalled, keeping the library"
        });
        // Last, as the log goes with it.
        if remove_library {
            platform::remove_library();
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start MATHOM from `folder`, adding a desktop shortcut first if asked.
#[tauri::command]
fn open(folder: String, shortcut: bool) -> Result<(), String> {
    if shortcut {
        // A shortcut that couldn't be made isn't worth stopping for.
        let _ = platform::desktop_shortcut(&folder);
    }
    platform::open(&folder)
}

/// Add a desktop shortcut without opening MATHOM (closing the window instead).
#[tauri::command]
fn add_shortcut(folder: String) -> Result<(), String> {
    platform::desktop_shortcut(&folder)
}

/// Show a folder in Explorer: the library, so it can be copied before it's deleted.
#[tauri::command]
fn show_folder(folder: String) -> Result<(), String> {
    platform::show_folder(&folder)
}

/// Install or update without a window; the installer's exit code.
fn without_window(launch: &Launch) -> i32 {
    let install = if launch.update {
        target(&platform::installs(), launch.installed.as_deref())
    } else {
        None
    };
    let everyone = if launch.update {
        let everyone = install.as_ref().is_some_and(|install| install.everyone);
        // An update installed as MATHOM quits doesn't ask for an administrator: it waits
        // for Restart to update instead.
        if everyone && !launch.restart {
            return 0;
        }
        everyone
    } else {
        launch.everyone
    };
    // Updates for everyone ask for an administrator; IT tools (`/S /ALLUSERS`) run as one.
    let elevate = launch.update && everyone;
    let args = if launch.update {
        update_args(&launch.pass_on, install.as_ref())
    } else {
        installer_args(&launch.pass_on)
    };
    match platform::run_installer(everyone, &args, elevate) {
        Ok(()) => {
            record::note("installed, without a window");
            0
        }
        Err(error) => {
            record::note(&format!("couldn't install, without a window: {error}"));
            eprintln!("{error}");
            1
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if platform::is_uninstaller() {
        let from_temporary_copy = args
            .iter()
            .any(|arg| arg.to_ascii_uppercase().starts_with("/UNINSTALL="));
        if !from_temporary_copy {
            // Started with the uninstaller's own flags (Tauri's installer does, before
            // reinstalling): hand over to it, without a window.
            if !args.is_empty() {
                std::process::exit(platform::run_uninstaller_as_asked(&args));
            }
            // Started from MATHOM's folder: run from a copy elsewhere, so the folder (this
            // program with it) can go.
            platform::run_from_temporary_copy();
            return;
        }
    }
    let started = args.join(" ");
    let launch = parse(args);
    let uninstalling = launch.uninstall.is_some();
    let windowless = launch.silent || (launch.update && !launch.restart);
    record::note(&format!(
        "started ({}{}) with: {started}",
        if launch.update {
            "update"
        } else if uninstalling {
            "uninstall"
        } else {
            "install"
        },
        if windowless { ", without a window" } else { "" },
    ));
    if windowless || !platform::can_show_window() {
        if windowless || launch.update {
            std::process::exit(without_window(&launch));
        }
        platform::run_installer_with_its_pages();
        return;
    }
    let built = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(launch)
        .invoke_handler(tauri::generate_handler![
            info,
            check_folder,
            choose_folder,
            running,
            install,
            update,
            uninstall,
            open,
            add_shortcut,
            show_folder
        ])
        .setup(|app| {
            let launch = app.state::<Launch>();
            let title = if launch.uninstall.is_some() {
                "Uninstall MATHOM"
            } else if launch.update {
                "Updating MATHOM"
            } else {
                "Install MATHOM"
            };
            let window =
                WebviewWindowBuilder::new(app, "setup", WebviewUrl::App("index.html".into()))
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
                    // The window's browser data goes to a temporary folder, not next to the
                    // app's.
                    .data_directory(std::env::temp_dir().join("mathom-setup"))
                    // An update's window is only there for the few seconds the update takes,
                    // and it starts as MATHOM closes, when Windows may leave a program started
                    // in the background behind the window in front: it stays on top.
                    .always_on_top(launch.update)
                    .build()?;
            if launch.update {
                let _ = window.set_focus();
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(error) = built {
        record::note(&format!("couldn't start: {error}"));
        eprintln!("MATHOM's setup couldn't start: {error}");
    }
    // The uninstall window ran from a temporary copy of itself: it goes too.
    if uninstalling {
        platform::delete_self_later();
    }
}

#[cfg(windows)]
mod platform {
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use super::{EVERYONE, Installed, JUST_ME, VERSION};

    /// The folder MATHOM is installed in, inside Program Files or your own programs folder,
    /// named as Tauri's installer names it (the product name in tauri.conf.json).
    pub const FOLDER: &str = "Mathom";
    /// The program, as Cargo names it.
    const EXE: &str = "mathom.exe";
    /// Don't flash a console window.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    /// MATHOM keeps running after the setup closes.
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    /// Where the installers record the installed app (their `UNINSTKEY`, by the product
    /// name), in the current user's registry or the PC's.
    const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Mathom";
    /// What the elevated installer's exit code is when the person said no to Windows.
    const CANCELLED: i32 = 1223;
    /// The AI providers whose keys MATHOM may have saved in Credential Manager, by the names
    /// it saves them under (`Provider::id` in src-tauri/src/assistant/mod.rs, which a test
    /// there keeps in step with this list).
    pub const KEY_NAMES: [&str; 4] = ["ollama", "anthropic", "openai", "gemini"];
    /// MATHOM's Windows Hello key for the vault (`CREDENTIAL` in src-tauri/src/vault/hello.rs).
    const HELLO_KEY: &str = "MATHOM vault";

    pub fn can_show_window() -> bool {
        tauri::webview_version().is_ok()
    }

    pub fn default_folder(everyone: bool) -> String {
        let base = if everyone {
            std::env::var_os("ProgramW6432").or_else(|| std::env::var_os("ProgramFiles"))
        } else {
            std::env::var_os("LOCALAPPDATA")
        };
        base.map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join(FOLDER)
            .display()
            .to_string()
    }

    /// The library, where the app keeps it (Tauri's data folder for it, in the roaming
    /// AppData).
    pub fn library_folder() -> Option<PathBuf> {
        Some(PathBuf::from(std::env::var_os("APPDATA")?).join(super::APP_ID))
    }

    /// MATHOM as installed just for you, then for everyone.
    pub fn installs() -> Vec<Installed> {
        [
            (windows_registry::CURRENT_USER, false),
            (windows_registry::LOCAL_MACHINE, true),
        ]
        .into_iter()
        .filter_map(|(root, everyone)| {
            let key = root.open(UNINSTALL_KEY).ok()?;
            let folder = key.get_string("InstallLocation").ok()?;
            let folder = folder.trim().trim_matches('"').to_string();
            (!folder.is_empty()).then(|| Installed {
                folder,
                version: key.get_string("DisplayVersion").ok(),
                everyone,
            })
        })
        .collect()
    }

    pub fn running() -> bool {
        Command::new("tasklist")
            .args(["/FI", &format!("IMAGENAME eq {EXE}"), "/FO", "CSV", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .is_ok_and(|output| {
                String::from_utf8_lossy(&output.stdout)
                    .to_ascii_lowercase()
                    .contains(&format!("\"{EXE}\""))
            })
    }

    /// The installer, written where it can run from.
    fn installer_file(everyone: bool) -> Result<PathBuf, String> {
        let (bytes, kind) = if everyone {
            (EVERYONE, "everyone")
        } else {
            (JUST_ME, "user")
        };
        if bytes.is_empty() {
            return Err("This setup was built without MATHOM inside it.".into());
        }
        let path = std::env::temp_dir().join(format!("Mathom-{VERSION}-{kind}-installer.exe"));
        std::fs::write(&path, bytes)
            .map_err(|e| format!("Couldn't unpack the installer ({e})."))?;
        Ok(path)
    }

    /// Run an installer with `args` and wait for it. For everyone, with `elevate`, Windows
    /// asks for an administrator first.
    pub fn run_installer(everyone: bool, args: &[String], elevate: bool) -> Result<(), String> {
        let installer = installer_file(everyone)?;
        let code = if everyone && elevate {
            elevated(&installer, args)
        } else {
            let mut command = Command::new(&installer);
            for arg in args {
                // NSIS reads `/D=` without quotes, even with spaces.
                if arg.to_ascii_uppercase().starts_with("/D=") {
                    command.raw_arg(arg);
                } else {
                    command.arg(arg);
                }
            }
            command
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Couldn't start the installer ({e})."))
                .map(|status| status.code().unwrap_or(-1))
        };
        let _ = std::fs::remove_file(&installer);
        match code? {
            0 => Ok(()),
            CANCELLED => Err(
                "Windows didn't get an administrator's permission, so nothing was changed.".into(),
            ),
            1 => Err("The installer stopped before finishing. Is MATHOM still open?".into()),
            code => Err(format!(
                "The installer stopped with an error (code {code})."
            )),
        }
    }

    /// The installer started through Windows' "Run as administrator" (PowerShell's
    /// Start-Process -Verb RunAs), which shows the permission prompt; its exit code.
    fn elevated(installer: &Path, args: &[String]) -> Result<i32, String> {
        let quote = |text: &str| format!("'{}'", text.replace('\'', "''"));
        let list = args
            .iter()
            .map(|arg| quote(arg))
            .collect::<Vec<_>>()
            .join(",");
        let script = format!(
            "try {{ $p = Start-Process -FilePath {} -ArgumentList {} -Verb RunAs -PassThru -ErrorAction Stop; $p.WaitForExit(); exit $p.ExitCode }} catch {{ exit {} }}",
            quote(&installer.display().to_string()),
            list,
            CANCELLED
        );
        Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Couldn't ask Windows for an administrator ({e})."))
            .map(|status| status.code().unwrap_or(-1))
    }

    fn app(folder: &str) -> PathBuf {
        Path::new(folder).join(EXE)
    }

    pub fn open(folder: &str) -> Result<(), String> {
        Command::new(app(folder))
            .current_dir(folder)
            .creation_flags(DETACHED_PROCESS)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Couldn't open MATHOM ({e})."))
    }

    /// A shortcut on the desktop, made by Windows' own shell object (through PowerShell),
    /// on whichever folder the desktop really is (OneDrive moves it, for example). Named as
    /// the Start menu's is.
    pub fn desktop_shortcut(folder: &str) -> Result<(), String> {
        let quote = |text: &str| format!("'{}'", text.replace('\'', "''"));
        let target = app(folder).display().to_string();
        let script = format!(
            "$desktop = [Environment]::GetFolderPath('Desktop'); \
             $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop '{FOLDER}.lnk')); \
             $link.TargetPath = {}; $link.WorkingDirectory = {}; $link.Save()",
            quote(&target),
            quote(folder)
        );
        let status = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Couldn't add the shortcut ({e})."))?;
        if status.success() {
            Ok(())
        } else {
            Err("Couldn't add the shortcut.".into())
        }
    }

    pub fn show_folder(folder: &str) -> Result<(), String> {
        Command::new("explorer")
            .arg(folder)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Couldn't open Explorer ({e})."))
    }

    pub fn run_installer_with_its_pages() {
        if let Ok(installer) = installer_file(false) {
            let _ = Command::new(installer).spawn();
        }
    }

    /// This is the uninstall window: installed beside MATHOM as `mathom-uninstall.exe`.
    pub fn is_uninstaller() -> bool {
        std::env::current_exe()
            .ok()
            .and_then(|exe| {
                exe.file_name()
                    .map(|name| name.to_string_lossy().to_ascii_lowercase())
            })
            .is_some_and(|name| name.contains("uninstall"))
    }

    /// Run the uninstall window from a copy in the temporary folder, for MATHOM's folder.
    pub fn run_from_temporary_copy() {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        let Some(folder) = exe.parent().map(|folder| folder.display().to_string()) else {
            return;
        };
        let copy =
            std::env::temp_dir().join(format!("mathom-uninstall-{}.exe", std::process::id()));
        if std::fs::copy(&exe, &copy).is_ok() {
            let _ = Command::new(&copy)
                .arg(format!("/UNINSTALL={folder}"))
                .spawn();
        }
    }

    /// Started with the uninstaller's flags: run `uninstall.exe` beside this program with
    /// them, and wait; its exit code.
    pub fn run_uninstaller_as_asked(args: &[String]) -> i32 {
        let Some(uninstaller) = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(|folder| folder.join("uninstall.exe")))
        else {
            return 2;
        };
        let mut command = Command::new(uninstaller);
        for arg in args {
            // NSIS reads `_?=` without quotes, even with spaces.
            if arg.starts_with("_?=") {
                command.raw_arg(arg);
            } else {
                command.arg(arg);
            }
        }
        command
            .status()
            .ok()
            .and_then(|status| status.code())
            .unwrap_or(2)
    }

    /// Run MATHOM's uninstaller silently (through Windows' administrator prompt, for an
    /// install for everyone), and wait until it's done: it carries on from a copy of itself,
    /// so its uninstall entry going is the sign.
    pub fn uninstall(folder: &str, everyone: bool) -> Result<(), String> {
        let uninstaller = Path::new(folder).join("uninstall.exe");
        if !uninstaller.is_file() {
            return Err("MATHOM's uninstaller isn't in its folder any more.".into());
        }
        let code = if everyone {
            elevated(&uninstaller, &["/S".to_string()])?
        } else {
            Command::new(&uninstaller)
                .arg("/S")
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Couldn't start the uninstaller ({e})."))?
                .code()
                .unwrap_or(-1)
        };
        match code {
            0 => {}
            CANCELLED => {
                return Err(
                    "Windows didn't get an administrator's permission, so nothing was changed."
                        .into(),
                );
            }
            code => {
                return Err(format!(
                    "The uninstaller stopped with an error (code {code})."
                ));
            }
        }
        let gone = || {
            !installs()
                .iter()
                .any(|install| super::same_folder(&install.folder, folder))
        };
        for _ in 0..600 {
            if gone() {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        Err("The uninstaller hasn't finished. Is MATHOM still open?".into())
    }

    /// Everything MATHOM keeps for the person running this: the library (the app's roaming
    /// data folder), the window's data and logs (the local one, as the uninstaller's own
    /// "Delete the application data" does), the AI providers' keys in Credential Manager,
    /// and the Windows Hello key that opens the vault.
    pub fn remove_library() {
        for key in KEY_NAMES {
            if let Ok(entry) = keyring::Entry::new(super::APP_ID, key) {
                let _ = entry.delete_credential();
            }
        }
        forget_hello_key();
        for variable in ["APPDATA", "LOCALAPPDATA"] {
            if let Some(base) = std::env::var_os(variable) {
                let _ = std::fs::remove_dir_all(PathBuf::from(base).join(super::APP_ID));
            }
        }
    }

    fn forget_hello_key() {
        use windows::Security::Credentials::KeyCredentialManager;
        use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
        use windows::core::HSTRING;
        // Already started is fine.
        // SAFETY: starts WinRT on this thread, which only WinRT calls below use.
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
        let _ =
            KeyCredentialManager::DeleteAsync(&HSTRING::from(HELLO_KEY)).and_then(|op| op.join());
    }

    /// Delete this program (a temporary copy) once it has closed.
    pub fn delete_self_later() {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        if !exe.starts_with(std::env::temp_dir()) {
            return;
        }
        let _ = Command::new("cmd")
            .args([
                "/C",
                "ping",
                "-n",
                "3",
                "127.0.0.1",
                ">NUL",
                "&",
                "del",
                "/F",
                "/Q",
            ])
            .arg(&exe)
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .spawn();
    }
}

/// Elsewhere there's nothing to install: enough to work on the window.
#[cfg(not(windows))]
mod platform {
    use std::path::PathBuf;

    use super::Installed;

    const ONLY_WINDOWS: &str = "MATHOM's setup only installs on Windows.";

    pub const FOLDER: &str = "Mathom";

    pub fn can_show_window() -> bool {
        true
    }

    pub fn default_folder(everyone: bool) -> String {
        std::env::temp_dir()
            .join(if everyone { "everyone" } else { "you" })
            .join(FOLDER)
            .display()
            .to_string()
    }

    pub fn library_folder() -> Option<PathBuf> {
        None
    }

    pub fn installs() -> Vec<Installed> {
        Vec::new()
    }

    pub fn running() -> bool {
        false
    }

    pub fn run_installer(_everyone: bool, _args: &[String], _elevate: bool) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn open(_folder: &str) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn desktop_shortcut(_folder: &str) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn show_folder(_folder: &str) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn run_installer_with_its_pages() {}

    pub fn is_uninstaller() -> bool {
        false
    }

    pub fn run_from_temporary_copy() {}

    pub fn run_uninstaller_as_asked(_args: &[String]) -> i32 {
        2
    }

    pub fn uninstall(_folder: &str, _everyone: bool) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn remove_library() {}

    pub fn delete_self_later() {}
}

#[cfg(test)]
mod tests {
    use super::{Installed, Launch, folder_size, installer_args, parse, target, update_args};

    fn args(line: &str) -> Vec<String> {
        line.split(' ').map(String::from).collect()
    }

    #[test]
    fn reads_what_the_updater_starts_it_with() {
        // Tauri's updater: passive, update, restart, the app's own arguments, then MATHOM's.
        let launch = parse(args("/P /UPDATE /R /ARGS /INSTALLED=C:\\Apps\\Mathom"));
        assert!(launch.update && launch.restart && !launch.silent && !launch.everyone);
        assert_eq!(launch.installed.as_deref(), Some("C:\\Apps\\Mathom"));
        assert_eq!(launch.pass_on, args("/UPDATE /R /ARGS"));
        assert_eq!(installer_args(&launch.pass_on), args("/S /UPDATE /R /ARGS"));
    }

    #[test]
    fn updates_mathom_in_its_own_folder() {
        let install = Installed {
            folder: "D:\\My Tools\\Mathom".into(),
            version: None,
            everyone: false,
        };
        let launch = parse(args("/P /UPDATE /R /INSTALLED=D:\\My"));
        // The folder it's in goes to the installer, last, whatever the registry says.
        assert_eq!(
            update_args(&launch.pass_on, Some(&install)),
            ["/S", "/UPDATE", "/R", "/D=D:\\My Tools\\Mathom"].map(String::from)
        );
        // A folder that came for it wins, and with nothing installed, nothing's added.
        assert_eq!(
            update_args(&args("/UPDATE /D=E:\\Mathom"), Some(&install)),
            args("/S /UPDATE /D=E:\\Mathom")
        );
        assert_eq!(update_args(&args("/UPDATE"), None), args("/S /UPDATE"));
    }

    #[test]
    fn reads_an_update_at_quitting() {
        let launch = parse(args("/P /UPDATE"));
        assert!(launch.update && !launch.restart);
        assert_eq!(installer_args(&launch.pass_on), args("/S /UPDATE"));
    }

    #[test]
    fn reads_a_silent_install_for_everyone() {
        let launch = parse(args("/S /D=D:\\Tools\\Mathom /ALLUSERS /NS"));
        assert!(launch.silent && launch.everyone && !launch.update);
        // The folder goes last, as NSIS wants it.
        assert_eq!(
            installer_args(&launch.pass_on),
            args("/S /NS /D=D:\\Tools\\Mathom")
        );
    }

    #[test]
    fn reads_the_uninstall_window_s_folder() {
        let launch = parse(args("/UNINSTALL=C:\\Users\\sam\\AppData\\Local\\Mathom"));
        assert_eq!(
            launch.uninstall.as_deref(),
            Some("C:\\Users\\sam\\AppData\\Local\\Mathom")
        );
        assert!(launch.pass_on.is_empty() && !launch.update && !launch.silent);
    }

    #[test]
    fn updates_the_mathom_that_asked() {
        let installs = [
            Installed {
                folder: "C:\\Users\\sam\\AppData\\Local\\Mathom".into(),
                version: None,
                everyone: false,
            },
            Installed {
                folder: "C:\\Program Files\\Mathom".into(),
                version: None,
                everyone: true,
            },
        ];
        let everyone = |folder: Option<&str>| {
            target(&installs, folder).is_some_and(|install| install.everyone)
        };
        assert!(everyone(Some("c:\\program files\\mathom\\")));
        assert!(!everyone(Some("C:\\Users\\sam\\AppData\\Local\\Mathom")));
        // Unknown, or not said (an older MATHOM): the one just for you first.
        assert!(!everyone(Some("D:\\Elsewhere")));
        assert!(!everyone(None));
        assert!(target(&installs[1..], None).is_some_and(|install| install.everyone));
        assert_eq!(Launch::default().installed, None);
    }

    #[test]
    fn measures_the_library_with_what_s_inside_it() {
        let dir = std::env::temp_dir().join(format!("mathom-setup-size-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("files/one")).unwrap();
        std::fs::write(dir.join("library.db"), [0u8; 1000]).unwrap();
        std::fs::write(dir.join("files/one/photo.jpg"), [0u8; 234]).unwrap();
        assert_eq!(folder_size(&dir), 1234);
        assert_eq!(folder_size(&dir.join("not there")), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
