//! The Rust types the interface sends and gets, written as TypeScript into
//! `src/lib/api/bindings` (the folder is set in `.cargo/config.toml`), so
//! `src/lib/api/types.ts` can't drift from them. `cargo test` writes them,
//! and fails when the files there were out of date, so a change to a type
//! that's checked in without its TypeScript fails CI.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use ts_rs::{Config, ExportError, TS};

/// Every type the interface uses directly. The types they're made of come
/// along with them.
fn export(cfg: &Config) -> Result<(), ExportError> {
    use crate::assistant::{self, ollama, papers, scan};
    use crate::{ai_apps, backup, frame, keys, maker, updates, vault};
    use mathom_core::*;

    // The library.
    Place::export_all(cfg)?;
    Item::export_all(cfg)?;
    ItemInput::export_all(cfg)?;
    ItemFilter::export_all(cfg)?;
    Overview::export_all(cfg)?;
    SearchResults::export_all(cfg)?;
    HomeStats::export_all(cfg)?;
    NewPlace::export_all(cfg)?;
    PlaceChanges::export_all(cfg)?;
    PlaceEdit::export_all(cfg)?;
    // Papers.
    Paper::export_all(cfg)?;
    PaperInput::export_all(cfg)?;
    PaperFound::export_all(cfg)?;
    PaperReadout::export_all(cfg)?;
    papers::PagePicture::export_all(cfg)?;
    papers::PaperAnswer::export_all(cfg)?;
    // Renewals and reminders.
    Renewal::export_all(cfg)?;
    RenewalInput::export_all(cfg)?;
    ReminderSettings::export_all(cfg)?;
    // The photo inbox.
    Scan::export_all(cfg)?;
    SuggestionInput::export_all(cfg)?;
    scan::Started::export_all(cfg)?;
    // 3D models.
    PlaceModel::export_all(cfg)?;
    ItemModel::export_all(cfg)?;
    StagedModel::export_all(cfg)?;
    ModelFacts::export_all(cfg)?;
    PiecePoses::export_all(cfg)?;
    // The vault.
    vault::VaultStatus::export_all(cfg)?;
    // Backup.
    backup::Status::export_all(cfg)?;
    backup::SetUp::export_all(cfg)?;
    backup::Place::export_all(cfg)?;
    copies::CopyInfo::export_all(cfg)?;
    copies::Found::export_all(cfg)?;
    // The assistant and AI apps.
    assistant::Settings::export_all(cfg)?;
    assistant::Test::export_all(cfg)?;
    keys::Kept::export_all(cfg)?;
    ollama::Status::export_all(cfg)?;
    ollama::Progress::export_all(cfg)?;
    // The 3D maker.
    maker::Settings::export_all(cfg)?;
    maker::Check::export_all(cfg)?;
    maker::make::ShopPage::export_all(cfg)?;
    maker::make::MakeFrom::export_all(cfg)?;
    maker::make::MakeProgress::export_all(cfg)?;
    maker::make::Made::export_all(cfg)?;
    ai_apps::AiApps::export_all(cfg)?;
    AiChange::export_all(cfg)?;
    BatchUndone::export_all(cfg)?;
    // Updates, and the window's own buttons.
    updates::UpdateInfo::export_all(cfg)?;
    updates::DownloadProgress::export_all(cfg)?;
    frame::Area::export_all(cfg)?;
    Ok(())
}

/// The `.ts` files in a folder, by name. Windows line endings read as Unix
/// ones, so a checkout that converted them still matches.
fn files(dir: &Path) -> BTreeMap<String, String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return BTreeMap::new();
    };
    entries
        .filter_map(|entry| {
            let path = entry.ok()?.path();
            let name = path.file_name()?.to_str()?.to_owned();
            let text = fs::read_to_string(&path).ok()?;
            name.ends_with(".ts")
                .then(|| (name, text.replace("\r\n", "\n")))
        })
        .collect()
}

#[test]
fn the_typescript_types_match_the_rust_ones() {
    let dir = Config::from_env().out_dir().to_path_buf();
    let made = tempfile::tempdir().unwrap();
    export(&Config::from_env().with_out_dir(made.path())).unwrap();
    let (mut made, had) = (files(made.path()), files(&dir));
    assert!(!made.is_empty(), "No TypeScript types were written.");
    let index: String = made
        .keys()
        .map(|name| {
            format!(
                "export type * from \"./{}\";\n",
                name.trim_end_matches(".ts")
            )
        })
        .collect();
    made.insert(
        "index.ts".into(),
        format!("// Every type in this folder. Written by src-tauri/src/bindings.rs.\n{index}"),
    );

    let mut changed = Vec::new();
    for (name, text) in &made {
        if had.get(name) != Some(text) {
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(name), text).unwrap();
            changed.push(name.as_str());
        }
    }
    for name in had.keys().filter(|name| !made.contains_key(*name)) {
        fs::remove_file(dir.join(name)).unwrap();
        changed.push(name.as_str());
    }
    assert!(
        changed.is_empty(),
        "The TypeScript types in {} were out of date, and now match the Rust ones. \
         Check in the changes to: {}",
        dir.display(),
        changed.join(", ")
    );
}
