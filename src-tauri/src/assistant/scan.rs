//! Scanning: a photo goes into the inbox, the assistant looks at it in the
//! background, and what it found waits there for someone to check. The UI
//! hears `scans-changed` whenever a scan finishes or fails.

use std::path::PathBuf;
use std::time::Instant;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use mathom_core::{Error, Found, Scan, SuggestionInput, picture};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

use super::reading::{Ask, BoxOrder, EDGE};
use super::{Assistant, Provider, ollama, providers};
use crate::AppState;
use crate::commands::with;

/// What the UI is told when a scan finishes or fails.
pub const CHANGED: &str = "scans-changed";

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "ScansStarted")]
pub struct Started {
    pub scans: Vec<Scan>,
    /// Files that couldn't be scanned, and why.
    pub problems: Vec<String>,
}

/// Puts photos in the inbox and starts the assistant on each.
#[tauri::command]
pub async fn scan_photos(app: AppHandle, paths: Vec<PathBuf>) -> Result<Started, String> {
    if !app.state::<Assistant>().settings().on {
        return Err("Turn the assistant on in Settings first.".into());
    }
    let mut scans = Vec::new();
    let mut problems = Vec::new();
    for path in paths {
        match add(&app, path).await {
            Ok(scan) => {
                start(&app, scan.id.clone());
                scans.push(scan);
            }
            Err(problem) => problems.push(problem),
        }
    }
    if scans.is_empty()
        && let Some(first) = problems.first()
    {
        return Err(first.clone());
    }
    Ok(Started { scans, problems })
}

/// Copies one photo into the inbox. Turning a big photo upright and
/// smaller takes a moment, so it happens without holding up the library.
async fn add(app: &AppHandle, source: PathBuf) -> Result<Scan, String> {
    let target =
        with(&app.state::<AppState>(), |s| Ok(s.scan_target())).map_err(|e| e.to_string())?;
    let kept = target.path.clone();
    let size = tauri::async_runtime::spawn_blocking(move || {
        picture::keep(&source, &kept).map(|size| (source, size))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let (source, size) = size;
    let file_name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Photo".into());
    with(&app.state::<AppState>(), |s| {
        s.insert_scan(&target, &file_name, size)
    })
    .map_err(|e| {
        let _ = std::fs::remove_file(&target.path);
        e.to_string()
    })
}

/// Tries a scan that failed again.
#[tauri::command]
pub async fn rescan(app: AppHandle, id: String) -> Result<Scan, String> {
    if !app.state::<Assistant>().settings().on {
        return Err("Turn the assistant on in Settings first.".into());
    }
    let scan =
        with(&app.state::<AppState>(), |s| s.restart_scan(&id)).map_err(|e| e.to_string())?;
    start(&app, id);
    Ok(scan)
}

#[tauri::command]
pub async fn scans(state: State<'_, AppState>) -> Result<Vec<Scan>, Error> {
    with(&state, |s| s.scans())
}

/// Changes a suggestion before it's added. Returns its scan.
#[tauri::command]
pub async fn edit_suggestion(
    state: State<'_, AppState>,
    id: String,
    input: SuggestionInput,
) -> Result<Scan, Error> {
    with(&state, |s| s.edit_suggestion(&id, input))
}

/// Adds the ticked suggestions as items and takes the scan out of the inbox.
/// Returns the new items' ids.
#[tauri::command]
pub async fn settle_scan(
    state: State<'_, AppState>,
    id: String,
    add: Vec<String>,
) -> Result<Vec<String>, Error> {
    with(&state, |s| s.settle_scan(&id, &add))
}

#[tauri::command]
pub async fn delete_scan(state: State<'_, AppState>, id: String) -> Result<(), Error> {
    with(&state, |s| s.delete_scan(&id))
}

/// Looks at a scan in the background, a couple at a time.
fn start(app: &AppHandle, id: String) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let assistant = app.state::<Assistant>();
        let outcome = match assistant.turns.acquire().await {
            Ok(_turn) => look(&app, &assistant, &id).await,
            Err(_) => Err("MATHOM is closing.".into()),
        };
        let state = app.state::<AppState>();
        let _ = with(&state, |s| match outcome {
            Ok(found) => s.finish_scan(&id, found),
            Err(error) => s.fail_scan(&id, &error),
        });
        let _ = app.emit(CHANGED, &id);
    });
}

/// Asks the assistant what's on a scanned photo.
async fn look(app: &AppHandle, assistant: &Assistant, id: &str) -> Result<Found, String> {
    let settings = assistant.settings();
    if !settings.on {
        return Err("The assistant was turned off. Turn it on in Settings to scan this.".into());
    }
    let (Some(provider), Some(model)) = (settings.provider, settings.model) else {
        return Err("Pick where the assistant runs in Settings.".into());
    };
    let (photo, places, currency) = with(&app.state::<AppState>(), |s| {
        Ok((s.scan_photo(id)?, s.place_paths()?, s.currency()?))
    })
    .map_err(|e| e.to_string())?;
    let picture =
        tauri::async_runtime::spawn_blocking(move || picture::for_assistant(&photo, EDGE))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
    let order = if provider == Provider::Gemini {
        BoxOrder::YFirst
    } else {
        BoxOrder::XFirst
    };
    let ask = Ask::new(&places, &currency, order, (picture.width, picture.height));
    let encoded = STANDARD.encode(&picture.jpeg);
    let started = Instant::now();
    let text = if provider == Provider::Ollama {
        ollama::chat(&assistant.http, &model, &ask, &encoded).await?
    } else {
        let key = assistant.key(provider)?;
        providers::read_photo(&assistant.http, provider, &key, &model, &ask, &encoded).await?
    };
    let millis = started.elapsed().as_millis() as i64;
    Ok(Found {
        model,
        millis,
        ..ask.read(&text)?
    })
}
