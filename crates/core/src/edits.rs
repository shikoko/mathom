//! What the UI sends to add places and change them. They deserialize from
//! camelCase JSON, like the types in `types.rs`. Fields left out are `None`.

use serde::Deserialize;
use ts_rs::TS;

use crate::types::{PlaceKind, Point, Rect};

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct NewPlace {
    pub parent_id: Option<String>,
    pub kind: PlaceKind,
    pub name: String,
    /// Order among its siblings. Levels use it for height: a level with a
    /// higher position is above one with a lower position. Defaults to last.
    #[serde(default)]
    pub position: Option<i64>,
}

/// Where a place sits on the floor plan: a rectangle or an outline of
/// corners for a room or a zone, a point for a piece of furniture.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct PlanInput {
    pub rect: Option<Rect>,
    /// A room's or zone's corners, in order around it. Its rectangle becomes
    /// the box around them, whatever `rect` says.
    #[serde(default)]
    pub outline: Option<Vec<Point>>,
    pub pin: Option<Point>,
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct PlaceChanges {
    pub name: Option<String>,
    /// Move the place under another parent.
    pub parent_id: Option<String>,
}

/// One change in [`crate::Store::edit_places`]: any of a new name, a new
/// parent and a new spot on the plan, for one place.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct PlaceEdit {
    pub id: String,
    pub name: Option<String>,
    pub parent_id: Option<String>,
    pub plan: Option<PlanInput>,
}
