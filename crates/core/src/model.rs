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
    /// A part of a room, like the kitchen of an open-plan room.
    Zone,
    Furniture,
    Container,
}

impl PlaceKind {
    pub fn as_str(self) -> &'static str {
        match self {
            PlaceKind::Home => "home",
            PlaceKind::Level => "level",
            PlaceKind::Room => "room",
            PlaceKind::Zone => "zone",
            PlaceKind::Furniture => "furniture",
            PlaceKind::Container => "container",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "home" => Some(PlaceKind::Home),
            "level" => Some(PlaceKind::Level),
            "room" => Some(PlaceKind::Room),
            "zone" => Some(PlaceKind::Zone),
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
                | (Zone, Some(Room))
                | (Furniture, Some(Room | Zone))
                | (Container, Some(Room | Zone | Furniture | Container))
        )
    }

    pub fn label(self) -> &'static str {
        match self {
            PlaceKind::Home => "home",
            PlaceKind::Level => "level",
            PlaceKind::Room => "room",
            PlaceKind::Zone => "zone",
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
    /// Rooms and zones: where they sit on the floor plan. For one that isn't
    /// a rectangle, the box around its outline.
    pub rect: Option<Rect>,
    /// Rooms and zones that aren't rectangles: their corners, in order around.
    pub outline: Option<Vec<Point>>,
    /// Furniture: where it stands on the floor plan.
    pub pin: Option<Point>,
    /// Rooms: their colour on the plan, a swatch name from [`SWATCHES`] or
    /// a custom `#rrggbb`. None is the theme's own colour.
    pub color: Option<String>,
    /// The room this place is in, or its own id if it is a room.
    pub room_id: Option<String>,
    /// The zone this place is in, or its own id if it is a zone.
    pub zone_id: Option<String>,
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
/// corners for a room or a zone, a point for a piece of furniture.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanInput {
    pub rect: Option<Rect>,
    /// A room's or zone's corners, in order around it. Its rectangle becomes
    /// the box around them, whatever `rect` says.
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
    /// The zone of its room the item is in, if any.
    pub zone_id: Option<String>,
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

/// What the Home widgets show, worked out from the whole library at once.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeStats {
    pub currency: String,
    pub item_count: i64,
    /// Every room in plan order, with what's in it at any depth.
    pub rooms: Vec<RoomStats>,
    /// Warranties that ended in the last 90 days or end in the next year,
    /// soonest first.
    pub warranties: Vec<ItemSummary>,
    /// Up to 24 things with a photo, the same ones all day.
    pub photos: Vec<ItemSummary>,
    /// What's missing from things: how many lack each detail, and the newest few.
    pub gaps: Vec<Gap>,
    pub value: ValueStats,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomStats {
    pub id: String,
    pub count: i64,
    /// Prices in the library's currency, added up.
    pub value_cents: i64,
    pub without_photo: i64,
}

/// A detail things can be missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum GapKind {
    Photo,
    Receipt,
    Price,
    Place,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gap {
    pub kind: GapKind,
    pub missing: i64,
    /// The newest few things missing it.
    pub some: Vec<ItemSummary>,
}

/// Prices in the library's currency, added up: all of them, those with a
/// receipt to prove them, and those still under warranty.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValueStats {
    pub total_cents: i64,
    pub with_receipt_cents: i64,
    pub under_warranty_cents: i64,
}

/// Where a scan stands: the assistant is looking at it, it's done and waits
/// to be checked, or it went wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScanState {
    Scanning,
    Done,
    Failed,
}

impl ScanState {
    pub fn as_str(self) -> &'static str {
        match self {
            ScanState::Scanning => "scanning",
            ScanState::Done => "done",
            ScanState::Failed => "failed",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "done" => ScanState::Done,
            "scanning" => ScanState::Scanning,
            _ => ScanState::Failed,
        }
    }
}

/// What a scanned photo is of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScanKind {
    /// Things themselves, each with a box round it.
    #[default]
    Things,
    /// A receipt or invoice: the things bought are its lines.
    Receipt,
}

impl ScanKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ScanKind::Things => "things",
            ScanKind::Receipt => "receipt",
        }
    }

    pub fn parse(value: &str) -> Self {
        if value == "receipt" {
            ScanKind::Receipt
        } else {
            ScanKind::Things
        }
    }
}

/// A photo the assistant looked at, with what it found, waiting in the inbox.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub id: String,
    /// The name of the file that was scanned.
    pub file_name: String,
    /// Absolute path of the copy that was scanned, turned upright.
    pub photo: String,
    pub width: u32,
    pub height: u32,
    pub state: ScanState,
    pub error: Option<String>,
    /// What the assistant says the photo shows.
    pub title: Option<String>,
    pub kind: ScanKind,
    /// For a receipt: the shop, and the day the things were bought.
    pub shop: Option<String>,
    pub bought_on: Option<String>,
    pub model: Option<String>,
    /// How long the assistant took.
    pub millis: Option<i64>,
    pub created_at: String,
    pub suggestions: Vec<Suggestion>,
}

/// Where something is on a photo, as fractions of its width and height.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PhotoBox {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Something the assistant knows about a thing, like "Brand: Marshall".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Detail {
    pub label: String,
    pub value: String,
    /// Read off the photo, not guessed.
    pub seen: bool,
}

/// Something the assistant found on a photo that could become an item.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub id: String,
    pub name: String,
    #[serde(rename = "box")]
    pub photo_box: Option<PhotoBox>,
    pub details: Vec<Detail>,
    pub price_cents: Option<i64>,
    /// The price was printed on the photo, not guessed.
    pub price_seen: bool,
    pub currency: String,
    pub tag: Option<String>,
    pub place_id: Option<String>,
    /// From the home down to the place.
    pub place_path: Vec<Crumb>,
    /// Why the assistant picked that place.
    pub place_why: Option<String>,
    /// How sure it is of what the thing is: 1 not sure, 3 sure.
    pub sure: u8,
    /// A question for the owner.
    pub ask: Option<String>,
    /// Small, cheap or throwaway: it starts unticked.
    pub leave_out: bool,
}

/// What the assistant sent back for a photo, read and checked by the shell.
#[derive(Debug, Clone, Default)]
pub struct Found {
    pub title: Option<String>,
    pub kind: ScanKind,
    pub shop: Option<String>,
    /// `YYYY-MM-DD`; anything else is dropped.
    pub bought_on: Option<String>,
    pub model: String,
    pub millis: i64,
    pub things: Vec<NewSuggestion>,
}

#[derive(Debug, Clone)]
pub struct NewSuggestion {
    pub name: String,
    pub photo_box: Option<PhotoBox>,
    pub details: Vec<Detail>,
    pub price_cents: Option<i64>,
    pub price_seen: bool,
    pub tag: Option<String>,
    pub place_id: Option<String>,
    pub place_why: Option<String>,
    pub sure: u8,
    pub ask: Option<String>,
    pub leave_out: bool,
}

/// A suggestion as the owner changed it before adding it.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestionInput {
    pub name: String,
    pub place_id: Option<String>,
    pub price_cents: Option<i64>,
    #[serde(default)]
    pub details: Vec<Detail>,
}

/// A place as the assistant is told about it: an id and where it is,
/// like "Ground floor › Office › Desk".
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacePath {
    pub id: String,
    pub kind: PlaceKind,
    pub path: String,
}

/// A 3D scan of a piece of furniture: the file as it came from the phone
/// app, and the light copy the house draws.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceModel {
    pub place_id: String,
    /// The name of the file as it came, like "couch.glb".
    pub file_name: String,
    /// Absolute paths: the file as it came, and the light copy (GLB).
    pub original: String,
    pub light: String,
    /// In bytes.
    pub size: i64,
    pub light_size: i64,
    pub triangles: i64,
    pub light_triangles: i64,
    /// In metres: across its front, front to back, and tall.
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    /// A piece's: how far it's turned from standing with its back to the
    /// nearest wall. A room's: how far it's turned on the plan. In radians.
    pub turn: f64,
    /// A room's scan: the outline its walls make on the floor, in metres
    /// round its own middle.
    pub outline: Option<Vec<Point>>,
    /// A room's scan: its ceiling's height over its floor, in metres.
    pub ceiling: Option<f64>,
    /// A room's scan: where its middle is on the plan, once it's been put there.
    pub at: Option<Point>,
    pub updated_at: String,
}

/// A scan file copied in to be looked at before it's kept.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedModel {
    pub id: String,
    pub file_name: String,
    /// Absolute path of the copy, with the files it uses beside it.
    pub path: String,
    /// In bytes, with the files it uses.
    pub size: i64,
}

/// What the UI worked out from a scan while making its light copy.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFacts {
    pub triangles: i64,
    pub light_triangles: i64,
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    /// A room's scan: the outline its walls make on the floor, in metres.
    #[serde(default)]
    pub outline: Option<Vec<Point>>,
    /// A room's scan: its ceiling's height over its floor, in metres.
    #[serde(default)]
    pub ceiling: Option<f64>,
}
