//! The bridge between the UI and the core. Each command locks the library,
//! does one thing and returns JSON; errors arrive in the UI as messages.

use std::path::PathBuf;

use chrono::{Local, NaiveDate};
use mathom_core::{
    AttachmentKind, Error, HomeStats, Item, ItemFilter, ItemInput, ItemModel, ItemSummary,
    ModelFacts, ModelKind, NewPlace, Overview, PieceBox, PiecePoses, Place, PlaceChanges,
    PlaceEdit, PlaceModel, PlanInput, Point, SearchResults, StagedModel, Store,
};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::AppState;

type Result<T> = std::result::Result<T, Error>;

pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

pub(crate) fn with<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut Store) -> Result<T>,
) -> Result<T> {
    let mut store = state.0.lock().map_err(|_| {
        Error::Invalid("The library is busy after an error. Restart Mathom.".into())
    })?;
    f(&mut store)
}

#[tauri::command]
pub async fn overview(state: State<'_, AppState>) -> Result<Overview> {
    with(&state, |s| s.overview(today()))
}

#[tauri::command]
pub async fn home_stats(state: State<'_, AppState>) -> Result<HomeStats> {
    with(&state, |s| s.home_stats(today()))
}

#[tauri::command]
pub async fn places(state: State<'_, AppState>) -> Result<Vec<Place>> {
    with(&state, |s| s.places())
}

#[tauri::command]
pub async fn create_place(state: State<'_, AppState>, input: NewPlace) -> Result<Place> {
    with(&state, |s| s.create_place(input))
}

#[tauri::command]
pub async fn update_place(
    state: State<'_, AppState>,
    id: String,
    changes: PlaceChanges,
) -> Result<Place> {
    with(&state, |s| s.update_place(&id, changes))
}

#[tauri::command]
pub async fn set_place_plan(
    state: State<'_, AppState>,
    id: String,
    plan: PlanInput,
) -> Result<Place> {
    with(&state, |s| s.set_place_plan(&id, plan))
}

#[tauri::command]
pub async fn edit_places(state: State<'_, AppState>, edits: Vec<PlaceEdit>) -> Result<()> {
    with(&state, |s| s.edit_places(edits))
}

#[tauri::command]
pub async fn name_ground_floor(
    state: State<'_, AppState>,
    home_id: String,
    name: String,
) -> Result<Place> {
    with(&state, |s| s.name_ground_floor(&home_id, &name))
}

#[tauri::command]
pub async fn set_place_color(
    state: State<'_, AppState>,
    id: String,
    color: Option<String>,
) -> Result<Place> {
    with(&state, |s| s.set_place_color(&id, color))
}

#[tauri::command]
pub async fn delete_place(state: State<'_, AppState>, id: String) -> Result<()> {
    with(&state, |s| s.delete_place(&id))
}

/// Every piece's 3D model.
#[tauri::command]
pub async fn models(state: State<'_, AppState>) -> Result<Vec<PlaceModel>> {
    with(&state, |s| s.models())
}

/// Copies a model file in, to be looked at before it's kept.
#[tauri::command]
pub async fn stage_model(state: State<'_, AppState>, path: PathBuf) -> Result<StagedModel> {
    with(&state, |s| s.stage_model(&path))
}

#[tauri::command]
pub async fn discard_staged_model(state: State<'_, AppState>, id: String) -> Result<()> {
    with(&state, |s| s.discard_staged_model(&id))
}

/// A light copy the UI made, which comes as the request's body, with the
/// staged model's id, what it's for (the `target` header) and its facts in
/// the headers, so megabytes aren't sent as JSON.
fn light_copy<'a>(
    request: &'a Request<'_>,
    target: &str,
) -> Result<(&'a [u8], &'a str, &'a str, ModelFacts)> {
    let InvokeBody::Raw(light) = request.body() else {
        return Err(Error::Invalid(
            "The scan's light copy didn't arrive.".into(),
        ));
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| Error::Invalid("The scan didn't arrive whole. Try it again.".into()))
    };
    let facts: ModelFacts = serde_json::from_str(header("x-facts")?)
        .map_err(|_| Error::Invalid("The scan didn't arrive whole. Try it again.".into()))?;
    Ok((light, header("x-staged")?, header(target)?, facts))
}

/// Keeps a staged model as a piece's or a room's.
#[tauri::command]
pub async fn keep_model(state: State<'_, AppState>, request: Request<'_>) -> Result<PlaceModel> {
    let (light, staged, place, facts) = light_copy(&request, "x-place")?;
    with(&state, |s| s.keep_model(staged, place, light, facts))
}

/// An item's own 3D model, if it has one.
#[tauri::command]
pub async fn item_model(state: State<'_, AppState>, item_id: String) -> Result<Option<ItemModel>> {
    with(&state, |s| s.item_model(&item_id))
}

/// Keeps a staged model as an item's.
#[tauri::command]
pub async fn keep_item_model(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<ItemModel> {
    let (light, staged, item, facts) = light_copy(&request, "x-item")?;
    with(&state, |s| s.keep_item_model(staged, item, light, facts))
}

#[tauri::command]
pub async fn remove_item_model(state: State<'_, AppState>, item_id: String) -> Result<()> {
    with(&state, |s| s.remove_item_model(&item_id))
}

#[tauri::command]
pub async fn turn_model(
    state: State<'_, AppState>,
    place_id: String,
    turn: f64,
) -> Result<PlaceModel> {
    with(&state, |s| s.turn_model(&place_id, turn))
}

/// Puts a room's model of a kind (its shape or its look) on the plan.
#[tauri::command]
pub async fn place_model(
    state: State<'_, AppState>,
    place_id: String,
    kind: ModelKind,
    at: Point,
    turn: f64,
) -> Result<PlaceModel> {
    with(&state, |s| s.set_model_place(&place_id, kind, at, turn))
}

#[tauri::command]
pub async fn remove_model(
    state: State<'_, AppState>,
    place_id: String,
    kind: ModelKind,
) -> Result<()> {
    with(&state, |s| s.remove_model(&place_id, kind))
}

/// Where rooms' scans have their pieces, and how pieces turned by hand face.
#[tauri::command]
pub async fn piece_poses(state: State<'_, AppState>) -> Result<PiecePoses> {
    with(&state, |s| s.piece_poses())
}

#[tauri::command]
pub async fn keep_piece_boxes(state: State<'_, AppState>, boxes: Vec<PieceBox>) -> Result<()> {
    with(&state, |s| s.keep_piece_boxes(boxes))
}

/// Turns a piece where it stands; none faces it as its room's scan has it.
#[tauri::command]
pub async fn turn_piece(
    state: State<'_, AppState>,
    place_id: String,
    turn: Option<f64>,
) -> Result<()> {
    with(&state, |s| s.turn_piece(&place_id, turn))
}

#[tauri::command]
pub async fn items(state: State<'_, AppState>, filter: ItemFilter) -> Result<Vec<ItemSummary>> {
    with(&state, |s| s.items(&filter))
}

#[tauri::command]
pub async fn item(state: State<'_, AppState>, id: String) -> Result<Item> {
    with(&state, |s| s.item(&id))
}

#[tauri::command]
pub async fn create_item(state: State<'_, AppState>, input: ItemInput) -> Result<Item> {
    with(&state, |s| s.create_item(input))
}

#[tauri::command]
pub async fn update_item(state: State<'_, AppState>, id: String, input: ItemInput) -> Result<Item> {
    with(&state, |s| s.update_item(&id, input))
}

#[tauri::command]
pub async fn delete_item(state: State<'_, AppState>, id: String) -> Result<()> {
    // Its 3D model goes with it.
    with(&state, |s| {
        s.delete_item(&id).inspect(|_| s.sweep_item_models())
    })
}

/// Copies files the user picked into the library. Returns the updated item.
#[tauri::command]
pub async fn add_attachments(
    state: State<'_, AppState>,
    item_id: String,
    kind: AttachmentKind,
    paths: Vec<PathBuf>,
) -> Result<Item> {
    with(&state, |s| {
        for path in &paths {
            s.add_attachment(&item_id, kind, path)?;
        }
        s.item(&item_id)
    })
}

/// Returns the updated item.
#[tauri::command]
pub async fn remove_attachment(state: State<'_, AppState>, id: String) -> Result<Item> {
    with(&state, |s| {
        let item_id = s.remove_attachment(&id)?;
        s.item(&item_id)
    })
}

/// Opens a file with the app the system uses for it.
#[tauri::command]
pub async fn open_attachment(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<()> {
    let attachment = with(&state, |s| s.attachment(&id))?;
    app.opener()
        .open_path(&attachment.path, None::<&str>)
        .map_err(|e| Error::Invalid(format!("Couldn't open {}: {e}", attachment.file_name)))
}

/// Opens a web address from an item's link field in the browser. Only web
/// addresses are opened, whatever the field says.
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> Result<()> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err(Error::Invalid("Only web addresses can be opened.".into()));
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| Error::Invalid(format!("Couldn't open {url}: {e}")))
}

#[tauri::command]
pub async fn search(state: State<'_, AppState>, query: String) -> Result<SearchResults> {
    with(&state, |s| s.search(&query))
}
