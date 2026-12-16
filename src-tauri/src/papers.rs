//! Papers: the commands the Papers screen uses. The screen opens each PDF to
//! draw its pages, and sends the words it reads off them back to be kept.

use std::path::PathBuf;

use mathom_core::{Error, Paper, PaperFound, PaperInput, PaperRead};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::commands::{today, with};

type Result<T> = std::result::Result<T, Error>;

#[tauri::command]
pub async fn papers(state: State<'_, AppState>) -> Result<Vec<Paper>> {
    with(&state, |s| s.papers())
}

/// Keeps a new paper, with copies of its files. When a file can't be copied
/// nothing is kept, so the form can be sent again.
#[tauri::command]
pub async fn create_paper(
    state: State<'_, AppState>,
    input: PaperInput,
    paths: Vec<PathBuf>,
) -> Result<Paper> {
    with(&state, |s| {
        let paper = s.create_paper(input)?;
        for path in &paths {
            if let Err(error) = s.add_paper_file(&paper.id, path) {
                let _ = s.delete_paper(&paper.id);
                return Err(error);
            }
        }
        s.paper(&paper.id)
    })
}

#[tauri::command]
pub async fn update_paper(
    state: State<'_, AppState>,
    id: String,
    input: PaperInput,
) -> Result<Paper> {
    with(&state, |s| s.update_paper(&id, input))
}

#[tauri::command]
pub async fn delete_paper(state: State<'_, AppState>, id: String) -> Result<()> {
    with(&state, |s| s.delete_paper(&id))
}

/// Copies more files into the library with a paper. Returns the paper.
#[tauri::command]
pub async fn add_paper_files(
    state: State<'_, AppState>,
    id: String,
    paths: Vec<PathBuf>,
) -> Result<Paper> {
    with(&state, |s| {
        for path in &paths {
            s.add_paper_file(&id, path)?;
        }
        s.paper(&id)
    })
}

/// Returns the paper.
#[tauri::command]
pub async fn remove_paper_file(
    state: State<'_, AppState>,
    id: String,
    file_id: String,
) -> Result<Paper> {
    with(&state, |s| {
        s.remove_paper_file(&id, &file_id)?;
        s.paper(&id)
    })
}

/// Keeps the words the screen read off each page of a PDF. Returns the paper.
#[tauri::command]
pub async fn set_paper_pages(
    state: State<'_, AppState>,
    id: String,
    file_id: String,
    pages: Vec<String>,
) -> Result<Paper> {
    with(&state, |s| {
        s.set_paper_pages(&id, &file_id, &pages, PaperRead::Pdf)?;
        s.paper(&id)
    })
}

#[tauri::command]
pub async fn find_in_papers(state: State<'_, AppState>, query: String) -> Result<Vec<PaperFound>> {
    with(&state, |s| s.find_in_papers(&query))
}

/// Makes a renewal of a paper's end date. Returns the paper.
#[tauri::command]
pub async fn remind_paper(state: State<'_, AppState>, id: String) -> Result<Paper> {
    with(&state, |s| s.remind_paper(&id, today()))
}

/// Opens one of a paper's files with the app the system uses for it.
#[tauri::command]
pub async fn open_paper_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    file_id: String,
) -> Result<()> {
    let file = with(&state, |s| s.paper_file(&id, &file_id))?;
    app.opener()
        .open_path(&file.path, None::<&str>)
        .map_err(|e| Error::Invalid(format!("Couldn't open {}: {e}", file.file_name)))
}

/// Shows one of a paper's files in its folder, in the system's file manager.
#[tauri::command]
pub async fn show_paper_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    file_id: String,
) -> Result<()> {
    let file = with(&state, |s| s.paper_file(&id, &file_id))?;
    app.opener()
        .reveal_item_in_dir(&file.path)
        .map_err(|e| Error::Invalid(format!("Couldn't show {}: {e}", file.file_name)))
}
