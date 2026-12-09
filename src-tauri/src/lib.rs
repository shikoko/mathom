mod assistant;
mod commands;
mod frame;
mod look;
#[cfg(windows)]
mod snap;
mod updates;

use std::path::PathBuf;
use std::sync::Mutex;

use mathom_core::Store;
use tauri::Manager;

/// The open library, shared by every command.
pub struct AppState(pub Mutex<Store>);

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Pending::default())
        .setup(|app| {
            let data_dir = data_dir(app)?;
            let mut store = Store::open(&data_dir)?;
            if sample_data() {
                store.seed_sample(commands::today())?;
            }
            store.stop_unfinished_scans()?;
            // Photos are shown straight from the library folder, and scans
            // from the inbox's.
            app.asset_protocol_scope()
                .allow_directory(store.files_dir(), true)?;
            app.asset_protocol_scope()
                .allow_directory(store.scans_dir(), false)?;
            app.manage(AppState(Mutex::new(store)));
            app.manage(assistant::Assistant::new(&data_dir));
            let look = look::LookFile::new(&data_dir);
            frame::open_main(app, look.saved())?;
            app.manage(look);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::overview,
            commands::home_stats,
            commands::places,
            commands::create_place,
            commands::update_place,
            commands::set_place_plan,
            commands::set_place_color,
            commands::delete_place,
            commands::items,
            commands::item,
            commands::create_item,
            commands::update_item,
            commands::delete_item,
            commands::add_attachments,
            commands::remove_attachment,
            commands::open_attachment,
            commands::open_link,
            commands::search,
            commands::load_sample,
            commands::clear_sample,
            frame::place_maximise,
            look::set_window_look,
            look::save_theme_file,
            look::open_theme_file,
            assistant::assistant,
            assistant::ollama_status,
            assistant::ollama_download,
            assistant::ollama_stop_download,
            assistant::check_key,
            assistant::turn_on_assistant,
            assistant::set_assistant,
            assistant::forget_key,
            assistant::test_assistant,
            assistant::scan::scan_photos,
            assistant::scan::rescan,
            assistant::scan::scans,
            assistant::scan::edit_suggestion,
            assistant::scan::settle_scan,
            assistant::scan::delete_scan,
            updates::can_update_app,
            updates::check_for_update,
            updates::download_update,
            updates::restart_to_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Mathom")
        .run(|app, event| {
            // A downloaded update that wasn't restarted for is installed as MATHOM quits.
            if let tauri::RunEvent::Exit = event {
                updates::install_on_quit(app);
            }
        });
}

/// Whether an empty library starts with the sample home: development builds do
/// unless `MATHOM_SAMPLE_DATA=0`, which shows the first run like a fresh install,
/// and any other value of it seeds a release build too.
fn sample_data() -> bool {
    match std::env::var_os("MATHOM_SAMPLE_DATA") {
        Some(value) => value != "0",
        None => cfg!(debug_assertions),
    }
}

/// `MATHOM_DATA_DIR` wins. Otherwise the app's data folder, with a separate
/// `dev` folder for debug builds so development never touches real data.
fn data_dir(app: &tauri::App) -> tauri::Result<PathBuf> {
    if let Some(dir) = std::env::var_os("MATHOM_DATA_DIR") {
        return Ok(PathBuf::from(dir));
    }
    let base = app.path().app_data_dir()?;
    Ok(if cfg!(debug_assertions) {
        base.join("dev")
    } else {
        base
    })
}
