//! The assistant and papers: reading one paper's pages, and answering a
//! question from what the papers say. Pages with words of their own are
//! sent as words; photos, and PDF pages that are scans, as pictures. The
//! screen draws a scanned PDF page for it, since only the screen opens PDFs.

mod questions;
mod reading;

use std::path::PathBuf;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use mathom_core::{PaperFile, PaperReadout, picture};
use serde::Deserialize;
use tauri::{AppHandle, Manager};
use ts_rs::TS;

use questions::Asking;
pub use questions::PaperAnswer;
use reading::{PaperAsk, Shown};

use super::asking::{self, Question};
use super::boxes::BoxOrder;
use super::reading::EDGE;
use super::{Assistant, Provider};
use crate::AppState;
use crate::commands::{today, with};

/// The most pictures sent with one paper, and the most of its words.
const MOST_PICTURES: usize = 8;
const MOST_CHARS: usize = 60_000;

/// The most pages a question is answered from.
const MOST_SOURCES: usize = 8;

/// A scanned PDF page the screen drew for the assistant, as a JPEG in
/// base64 no more than `EDGE` pixels on its longest side.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PagePicture {
    pub file_id: String,
    /// Counted from 1.
    pub page: u32,
    pub jpeg: String,
    pub width: u32,
    pub height: u32,
}

/// Where the assistant runs, once it's on.
fn provider(assistant: &Assistant) -> Result<Provider, String> {
    let settings = assistant.settings();
    if !settings.on {
        return Err("Turn the assistant on in Settings first.".into());
    }
    settings
        .provider
        .filter(|_| settings.model.is_some())
        .ok_or_else(|| "Pick where the assistant runs in Settings.".into())
}

fn is_photo(file: &PaperFile) -> bool {
    file.mime
        .as_deref()
        .is_some_and(|m| m.starts_with("image/"))
}

/// Has the assistant read a paper: fills in the details it doesn't have
/// yet, keeps the facts and a summary, and the words on its photos. Its
/// title is replaced when `retitle`, the screen's word that it was only
/// guessed from a file's name.
#[tauri::command]
pub async fn read_paper(
    app: AppHandle,
    id: String,
    pictures: Vec<PagePicture>,
    retitle: bool,
) -> Result<PaperReadout, String> {
    let assistant = app.state::<Assistant>();
    let provider = provider(&assistant)?;
    let state = app.state::<AppState>();
    let paper = with(&state, |s| s.paper(&id)).map_err(|e| e.to_string())?;

    let mut shown = Vec::new();
    let mut sent = Vec::new();
    let mut chars = 0;
    for file in &paper.files {
        if is_photo(file) {
            if sent.len() >= MOST_PICTURES {
                continue;
            }
            let path = PathBuf::from(&file.path);
            let picture =
                tauri::async_runtime::spawn_blocking(move || picture::for_assistant(&path, EDGE))
                    .await
                    .map_err(|e| e.to_string())?
                    .map_err(|e| format!("Couldn't open {}: {e}", file.file_name))?;
            sent.push(STANDARD.encode(&picture.jpeg));
            shown.push(Shown::Picture {
                file_id: file.id.clone(),
                page: 1,
                size: (picture.width, picture.height),
            });
            continue;
        }
        for page in 1..=file.pages.unwrap_or(0) {
            let words = with(&state, |s| s.paper_page_text(&id, &file.id, page))
                .map_err(|e| e.to_string())?;
            if !words.is_empty() {
                if chars >= MOST_CHARS {
                    continue;
                }
                let room = MOST_CHARS - chars;
                let words = match words.char_indices().nth(room) {
                    Some((cut, _)) => words[..cut].to_string(),
                    None => words,
                };
                chars += words.chars().count();
                shown.push(Shown::Words {
                    file_id: file.id.clone(),
                    page,
                    file_name: file.file_name.clone(),
                    words,
                });
            } else if let Some(drawn) = pictures
                .iter()
                .find(|p| p.file_id == file.id && p.page == page)
                && sent.len() < MOST_PICTURES
            {
                sent.push(drawn.jpeg.clone());
                shown.push(Shown::Picture {
                    file_id: file.id.clone(),
                    page,
                    size: (drawn.width, drawn.height),
                });
            }
        }
    }
    if shown.is_empty() {
        return Err(
            "There's nothing on this paper to read yet: add its PDF or a photo of each page."
                .into(),
        );
    }

    let ask = PaperAsk::new(
        &paper.title,
        shown,
        BoxOrder::of(provider),
        &today().to_string(),
    );
    let question = Question {
        system: reading::SYSTEM.into(),
        prompt: ask.prompt.clone(),
        schema: ask.schema.clone(),
        pictures: sent,
        declined: "to read this paper",
        too_much: "There was too much on this paper to read in one go.",
    };
    let answered = match assistant.turns.acquire().await {
        Ok(_turn) => asking::put(&assistant, &question).await?,
        Err(_) => return Err("MATHOM is closing.".into()),
    };
    let reading = ask.read(&answered.text, answered.model)?;
    with(&state, |s| s.keep_paper_reading(&id, reading, retitle)).map_err(|e| e.to_string())
}

/// Answers a question from the papers: their details, and the pages with
/// the question's words on them.
#[tauri::command]
pub async fn ask_papers(app: AppHandle, question: String) -> Result<PaperAnswer, String> {
    let question = question.trim();
    if question.is_empty() {
        return Err("Ask something, like when your passport ends.".into());
    }
    let assistant = app.state::<Assistant>();
    provider(&assistant)?;
    let (papers, sources) = with(&app.state::<AppState>(), |s| {
        Ok((s.papers()?, s.paper_sources(question, MOST_SOURCES)?))
    })
    .map_err(|e| e.to_string())?;
    if papers.is_empty() {
        return Err("Add a paper first, then ask about it.".into());
    }
    let ask = Asking::new(question, &papers, &sources, &today().to_string());
    let q = Question {
        system: questions::SYSTEM.into(),
        prompt: ask.prompt.clone(),
        schema: ask.schema.clone(),
        pictures: Vec::new(),
        declined: "to answer that",
        too_much: "The answer ran too long. Try a narrower question.",
    };
    let answered = asking::put(&assistant, &q).await?;
    Ok(PaperAnswer {
        model: answered.model,
        millis: answered.millis,
        ..ask.read(&answered.text)?
    })
}
