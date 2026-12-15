//! The types of 3D models: of furniture, rooms and items.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::types::Point;

/// What a model is made of. A mesh's light copy is a GLB; a Gaussian
/// splat's (millions of soft coloured dots, from apps like Scaniverse or
/// Polycam) is an SPZ.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ModelKind {
    #[default]
    Mesh,
    Splat,
}

impl ModelKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            ModelKind::Mesh => "mesh",
            ModelKind::Splat => "splat",
        }
    }

    pub(crate) fn from_str(text: &str) -> ModelKind {
        if text == "splat" {
            ModelKind::Splat
        } else {
            ModelKind::Mesh
        }
    }
}

/// A 3D model of a piece of furniture or a room: the file as it came from
/// the phone app, and the light copy the house draws.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PlaceModel {
    pub place_id: String,
    pub kind: ModelKind,
    /// The name of the file as it came, like "couch.glb".
    pub file_name: String,
    /// Absolute paths: the file as it came, and the light copy (GLB, or SPZ
    /// for a splat).
    pub original: String,
    pub light: String,
    /// In bytes.
    pub size: i64,
    pub light_size: i64,
    /// A mesh's triangles; a splat's splats.
    pub triangles: i64,
    pub light_triangles: i64,
    /// In metres: across its front, front to back, and tall.
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    /// A piece's: how far it's turned from standing with its back to the
    /// nearest wall. A room's: how far it's turned on the plan. In radians.
    pub turn: f64,
    /// A room's model: the outline its walls make on the floor, in metres
    /// round its own middle.
    pub outline: Option<Vec<Point>>,
    /// A room's model: its ceiling's height over its floor, in metres.
    pub ceiling: Option<f64>,
    /// A room's model: where its middle is on the plan, once it's been put there.
    pub at: Option<Point>,
    pub updated_at: String,
}

/// A 3D model of an item, shown turning on its page.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ItemModel {
    pub item_id: String,
    pub kind: ModelKind,
    pub file_name: String,
    /// Absolute paths: the file as it came, and the light copy.
    pub original: String,
    pub light: String,
    /// In bytes.
    pub size: i64,
    pub light_size: i64,
    /// A mesh's triangles; a splat's splats.
    pub triangles: i64,
    pub light_triangles: i64,
    /// In metres: across, front to back, and tall.
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    pub updated_at: String,
}

/// A model file copied in to be looked at before it's kept.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StagedModel {
    pub id: String,
    pub file_name: String,
    /// Absolute path of the copy, with the files it uses beside it.
    pub path: String,
    /// In bytes, with the files it uses.
    pub size: i64,
}

/// What the UI worked out from a model while making its light copy.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct ModelFacts {
    /// A mesh (GLB light copy) unless it says it's a splat (SPZ).
    #[serde(default)]
    pub kind: Option<ModelKind>,
    pub triangles: i64,
    pub light_triangles: i64,
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    /// A room's model: the outline its walls make on the floor, in metres.
    #[serde(default)]
    pub outline: Option<Vec<Point>>,
    /// A room's model: its ceiling's height over its floor, in metres.
    #[serde(default)]
    pub ceiling: Option<f64>,
}
