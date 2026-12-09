//! Types shared with the UI. They serialize to camelCase JSON, and the
//! TypeScript mirrors live in `src/lib/api/types.ts`.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PlaceKind {
    Home,
    /// A floor of a home. Homes with a single floor don't need one.
    Level,
    Room,
    Furniture,
    Container,
}

impl PlaceKind {
    pub fn as_str(self) -> &'static str {
        match self {
            PlaceKind::Home => "home",
            PlaceKind::Level => "level",
            PlaceKind::Room => "room",
            PlaceKind::Furniture => "furniture",
            PlaceKind::Container => "container",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "home" => Some(PlaceKind::Home),
            "level" => Some(PlaceKind::Level),
            "room" => Some(PlaceKind::Room),
            "furniture" => Some(PlaceKind::Furniture),
            "container" => Some(PlaceKind::Container),
            _ => None,
        }
    }

    /// Whether a place of this kind can sit directly inside `parent`.
    pub fn fits_in(self, parent: Option<PlaceKind>) -> bool {
        use PlaceKind::*;
        matches!(
            (self, parent),
            (Home, None)
                | (Level, Some(Home))
                | (Room, Some(Home | Level))
                | (Furniture, Some(Room))
                | (Container, Some(Room | Furniture | Container))
        )
    }

    pub fn label(self) -> &'static str {
        match self {
            PlaceKind::Home => "home",
            PlaceKind::Level => "level",
            PlaceKind::Room => "room",
            PlaceKind::Furniture => "piece of furniture",
            PlaceKind::Container => "container",
        }
    }
}

/// A rectangle on the home's floor plan, in plan units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// A point on the home's floor plan, in plan units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// One step of a place's path, used for breadcrumbs.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Crumb {
    pub id: String,
    pub name: String,
    pub kind: PlaceKind,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: PlaceKind,
    pub name: String,
    pub position: i64,
    /// Rooms: where the room sits on the floor plan. For a room that isn't
    /// a rectangle, the box around its outline.
    pub rect: Option<Rect>,
    /// Rooms that aren't rectangles: their corners, in order around the room.
    pub outline: Option<Vec<Point>>,
    /// Furniture: where it stands on the floor plan.
    pub pin: Option<Point>,
    /// Rooms: their colour on the plan, a swatch name from [`SWATCHES`] or
    /// a custom `#rrggbb`. None is the theme's own colour.
    pub color: Option<String>,
    /// The room this place is in, or its own id if it is a room.
    pub room_id: Option<String>,
    /// The level this place is on, or its own id if it is a level.
    pub level_id: Option<String>,
    /// From the home down to the parent.
    pub ancestors: Vec<Crumb>,
    /// Items stored directly here.
    pub item_count: i64,
    /// Items stored here or anywhere inside.
    pub total_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPlace {
    pub parent_id: Option<String>,
    pub kind: PlaceKind,
    pub name: String,
    /// Order among its siblings. Levels use it for height: a level with a
    /// higher position is above one with a lower position. Defaults to last.
    #[serde(default)]
    pub position: Option<i64>,
}

/// The named colours a room can take. The app turns each into a tint that
/// suits the theme, so they are stored by name, not as colours.
pub const SWATCHES: &[&str] = &["rose", "amber", "lime", "teal", "blue", "violet"];

/// Where a place sits on the floor plan: a rectangle or an outline of
/// corners for a room, a point for a piece of furniture.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanInput {
    pub rect: Option<Rect>,
    /// A room's corners, in order around it. Its rectangle becomes the box
    /// around them, whatever `rect` says.
    #[serde(default)]
    pub outline: Option<Vec<Point>>,
    pub pin: Option<Point>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceChanges {
    pub name: Option<String>,
    /// Move the place under another parent.
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    pub id: String,
    pub name: String,
    pub place_id: Option<String>,
    pub room_id: Option<String>,
    pub level_id: Option<String>,
    /// From the home down to the item's place.
    pub place_path: Vec<Crumb>,
    pub price_cents: Option<i64>,
    pub currency: Option<String>,
    pub purchased_on: Option<String>,
    pub warranty_until: Option<String>,
    pub tags: Vec<String>,
    /// Absolute path of the first photo.
    pub cover: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    #[serde(flatten)]
    pub summary: ItemSummary,
    pub purchased_from: Option<String>,
    pub serial: Option<String>,
    pub notes: Option<String>,
    pub updated_at: String,
    /// Fields added by hand, in their order.
    pub fields: Vec<ItemField>,
    pub photos: Vec<Attachment>,
    pub files: Vec<Attachment>,
}

/// What a field added by hand holds, which decides how it's checked and shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    Text,
    Number,
    Date,
    Link,
}

impl FieldKind {
    pub fn as_str(self) -> &'static str {
        match self {
            FieldKind::Text => "text",
            FieldKind::Number => "number",
            FieldKind::Date => "date",
            FieldKind::Link => "link",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "text" => FieldKind::Text,
            "number" => FieldKind::Number,
            "date" => FieldKind::Date,
            "link" => FieldKind::Link,
            _ => return None,
        })
    }
}

/// A field added to an item by hand, like "Model: XPS 13".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemField {
    pub label: String,
    pub kind: FieldKind,
    pub value: String,
}

/// What the UI sends to create or update an item. Updates replace every field.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemInput {
    pub name: String,
    pub place_id: Option<String>,
    pub price_cents: Option<i64>,
    pub currency: Option<String>,
    pub purchased_on: Option<String>,
    pub purchased_from: Option<String>,
    pub serial: Option<String>,
    pub warranty_until: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Fields added by hand. Ones left empty are dropped.
    #[serde(default)]
    pub fields: Vec<ItemField>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemFilter {
    /// Only items in this place or anywhere inside it.
    pub place_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentKind {
    Photo,
    File,
}

impl AttachmentKind {
    pub fn as_str(self) -> &'static str {
        match self {
            AttachmentKind::Photo => "photo",
            AttachmentKind::File => "file",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub item_id: String,
    pub kind: AttachmentKind,
    /// What the file is, like "Receipt" or "Manual".
    pub label: Option<String>,
    pub file_name: String,
    /// Absolute path on this computer.
    pub path: String,
    pub mime: Option<String>,
    pub size: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub item_count: i64,
    pub room_count: i64,
    /// Sum of the prices recorded in the default currency.
    pub total_value_cents: i64,
    pub currency: String,
    /// Warranties that end within the next 90 days, soonest first.
    pub ending_soon: Vec<ItemSummary>,
    pub recent: Vec<ItemSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub query: String,
    pub items: Vec<ItemSummary>,
    pub places: Vec<Place>,
}
