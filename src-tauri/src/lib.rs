mod ai_apps;
mod assistant;
mod backup;
#[cfg(test)]
mod bindings;
mod commands;
mod frame;
mod keys;
mod look;
mod maker;
mod papers;
mod platform;
mod renewals;
#[cfg(test)]
mod same_windows;
#[cfg(windows)]
mod snap;
mod tray;
mod updates;
mod vault;
mod window_place;

use std::process::ExitCode;
use std::sync::Mutex;

use mathom_core::Store;
use tauri::Manager;

/// The open library, shared by every command.
pub struct AppState(pub Mutex<Store>);

pub fn run() {
    tauri::Builder::default()
        // First, so that starting MATHOM again goes no further than this.
        .plugin(tauri_plugin_single_instance::init(tray::started_again))
        .plugin(tray::sign_in_plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(window_place::plugin())
        .manage(updates::Pending::default())
        .manage(vault::VaultState::default())
        .manage(tray::KeepRunning::default())
        .on_window_event(tray::on_window_event)
        // Photos and files in the vault, decrypted while it's open.
        .register_uri_scheme_protocol("vault", vault::serve)
        .setup(|app| {
            let data_dir =
                ai_apps::data_dir().ok_or("Couldn't find this computer's data folder.")?;
            // A backup copy put back is swapped in before the library opens.
            let restored = backup::finish_at_start(&data_dir)?;
            let mut store = Store::open(&data_dir)?;
            if sample_data() {
                store.seed_sample(commands::today())?;
            }
            let keep_running = store.reminder_settings()?.keep_running;
            store.stop_unfinished_scans()?;
            store.clear_staged_models()?;
            store.sweep_item_models();
            std::fs::create_dir_all(store.models_dir())?;
            app.manage(maker::Maker::new(
                &data_dir,
                store.models_dir().join("incoming"),
            ));
            // Photos are shown straight from the library folder, scans from
            // the inbox's, and furniture's 3D models from theirs.
            app.asset_protocol_scope()
                .allow_directory(store.files_dir(), true)?;
            app.asset_protocol_scope()
                .allow_directory(store.scans_dir(), false)?;
            app.asset_protocol_scope()
                .allow_directory(store.models_dir(), true)?;
            app.manage(AppState(Mutex::new(store)));
            app.manage(assistant::Assistant::new(&data_dir));
            app.manage(backup::BackupState::new(&data_dir, restored));
            let look = look::LookFile::new(&data_dir);
            // Started for sign-in, it waits in the tray, if it keeps running.
            frame::open_main(app, look.saved(), !(keep_running && tray::started_hidden()))?;
            tray::keep_running(app.handle(), keep_running);
            app.manage(look);
            // Copies left by a vault that wasn't locked (a crash, a power cut).
            vault::clear_opened_copies();
            vault::watch(app.handle().clone());
            renewals::watch(app.handle().clone());
            ai_apps::watch(app.handle().clone());
            backup::watch(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::overview,
            commands::home_stats,
            commands::places,
            commands::create_place,
            commands::update_place,
            commands::set_place_plan,
            commands::edit_places,
            commands::name_ground_floor,
            commands::models,
            commands::stage_model,
            commands::discard_staged_model,
            commands::keep_model,
            commands::turn_model,
            commands::place_model,
            commands::piece_poses,
            commands::keep_piece_boxes,
            commands::turn_piece,
            maker::maker,
            maker::save_maker_key,
            maker::maker_credits,
            maker::forget_maker_key,
            maker::make::read_shop,
            maker::make::make_model,
            maker::make::stage_shop_model,
            commands::remove_model,
            commands::item_model,
            commands::keep_item_model,
            commands::remove_item_model,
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
            papers::papers,
            papers::create_paper,
            papers::update_paper,
            papers::delete_paper,
            papers::add_paper_files,
            papers::remove_paper_file,
            papers::set_paper_pages,
            papers::find_in_papers,
            papers::remind_paper,
            papers::open_paper_file,
            papers::show_paper_file,
            renewals::renewals,
            renewals::create_renewal,
            renewals::update_renewal,
            renewals::delete_renewal,
            renewals::renew,
            renewals::snooze_renewal,
            renewals::add_renewal_files,
            renewals::remove_renewal_file,
            renewals::open_renewal_file,
            renewals::reminder_settings,
            renewals::set_reminder_settings,
            renewals::test_reminder,
            renewals::save_calendar,
            tray::start_at_sign_in,
            tray::set_start_at_sign_in,
            backup::backup_status,
            backup::backup_places,
            backup::set_up_backup,
            backup::start_backup,
            backup::set_backup,
            backup::set_backup_passphrase,
            backup::back_up_here_instead,
            backup::turn_off_backup,
            backup::forget_restored,
            backup::run::back_up_now,
            backup::run::stop_backup,
            backup::run::backup_copies,
            backup::run::put_back_copy,
            backup::restore::find_backups,
            backup::restore::open_backup,
            backup::restore::restore_backup,
            ai_apps::ai_apps,
            ai_apps::set_ai_apps,
            ai_apps::set_ai_changes,
            ai_apps::ai_changes,
            ai_apps::undo_ai_change,
            ai_apps::undo_ai_batch,
            frame::place_maximise,
            look::set_window_look,
            look::save_theme_file,
            look::open_theme_file,
            assistant::assistant,
            assistant::key_store,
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
            assistant::papers::read_paper,
            assistant::papers::ask_papers,
            updates::can_update_app,
            updates::check_for_update,
            updates::download_update,
            updates::restart_to_update,
            vault::vault_status,
            vault::create_vault,
            vault::unlock_vault,
            vault::unlock_vault_with_device,
            vault::lock_vault,
            vault::touch_vault,
            vault::vault_items,
            vault::vault_item,
            vault::vault_search,
            vault::vault_places,
            vault::create_vault_item,
            vault::update_vault_item,
            vault::delete_vault_item,
            vault::add_vault_attachments,
            vault::remove_vault_attachment,
            vault::open_vault_attachment,
            vault::move_into_vault,
            vault::move_out_of_vault,
            vault::set_vault_passphrase,
            vault::renew_vault_recovery_key,
            vault::set_vault_device,
            vault::set_vault_settings,
            vault::delete_vault,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Mathom")
        .run(|app, event| match event {
            // A downloaded update that wasn't restarted for is installed as MATHOM quits.
            tauri::RunEvent::Exit => {
                vault::lock(app);
                updates::install_on_quit(app);
            }
            // Clicking MATHOM in the Dock while it runs with its window closed.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => tray::show_main(app),
            _ => {}
        });
}

/// Whether an empty library starts with the sample home, to have something
/// to work on: only development builds do, unless `MATHOM_SAMPLE_DATA=0`,
/// which shows the first run like a fresh install. Releases always start
/// empty.
fn sample_data() -> bool {
    cfg!(debug_assertions)
        && std::env::var_os("MATHOM_SAMPLE_DATA").is_none_or(|value| value != "0")
}

/// `mathom mcp`: the server AI apps start to read the library. It opens no
/// window.
pub fn serve_ai_apps() -> ExitCode {
    ai_apps::serve()
}
