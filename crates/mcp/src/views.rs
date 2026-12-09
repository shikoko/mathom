//! What AI apps are sent: the library's records, cut down to what helps an
//! AI answer, with places as readable paths and prices as amounts.

use mathom_core::{Attachment, Crumb, Item, ItemSummary, Place, PlaceKind};
use schemars::JsonSchema;
use serde::Serialize;

/// A thing the user owns, in brief.
#[derive(Debug, Serialize, JsonSchema)]
pub struct ItemBrief {
    /// Pass it to `get_item` for everything about the thing.
    pub id: String,
    pub name: String,
    /// Where it's kept, from the floor or room down, like
    /// "Ground floor › Office › Desk". Missing when it has no place yet.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place_id: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// What it cost, like "129.99 EUR".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price: Option<String>,
    /// When it was bought, YYYY-MM-DD.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub purchased_on: Option<String>,
    /// The last day of its warranty, YYYY-MM-DD.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warranty_until: Option<String>,
}

impl ItemBrief {
    pub fn new(item: &ItemSummary, currency: &str) -> Self {
        ItemBrief {
            id: item.id.clone(),
            name: item.name.clone(),
            place: path(&item.place_path),
            place_id: item.place_id.clone(),
            tags: item.tags.clone(),
            price: item
                .price_cents
                .map(|cents| money(cents, item.currency.as_deref().unwrap_or(currency))),
            purchased_on: item.purchased_on.clone(),
            warranty_until: item.warranty_until.clone(),
        }
    }
}

/// Everything about one thing.
#[derive(Debug, Serialize, JsonSchema)]
pub struct ItemDetails {
    #[serde(flatten)]
    pub item: ItemBrief,
    /// The shop it came from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub purchased_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serial: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Fields the user added, like "Model: XPS 13".
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<Field>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub photos: Vec<File>,
    /// Files kept with it, like receipts and manuals.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<File>,
    /// When it was added to MATHOM, YYYY-MM-DD.
    pub added_on: String,
}

impl ItemDetails {
    pub fn new(item: &Item, currency: &str) -> Self {
        ItemDetails {
            item: ItemBrief::new(&item.summary, currency),
            purchased_from: item.purchased_from.clone(),
            serial: item.serial.clone(),
            notes: item.notes.clone(),
            fields: item
                .fields
                .iter()
                .map(|f| Field {
                    label: f.label.clone(),
                    value: f.value.clone(),
                })
                .collect(),
            photos: item.photos.iter().map(File::new).collect(),
            files: item.files.iter().map(File::new).collect(),
            added_on: item.summary.created_at.chars().take(10).collect(),
        }
    }
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Field {
    pub label: String,
    pub value: String,
}

/// A photo or file kept with a thing.
#[derive(Debug, Serialize, JsonSchema)]
pub struct File {
    /// What it is, like "Receipt" or "Manual".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub file_name: String,
    /// Where the file is on the user's computer.
    pub path: String,
}

impl File {
    fn new(a: &Attachment) -> Self {
        File {
            label: a.label.clone(),
            file_name: a.file_name.clone(),
            path: a.path.clone(),
        }
    }
}

/// A floor, room, zone, piece of furniture or container in the home.
#[derive(Debug, Serialize, JsonSchema)]
pub struct PlaceBrief {
    /// Pass it to `list_items` for the things in it.
    pub id: String,
    /// "level" (a floor), "room", "zone" (a part of an open-plan room, like
    /// its kitchen), "furniture" or "container".
    pub kind: String,
    pub name: String,
    /// Where it is, including its own name, like "Ground floor › Office › Desk".
    pub path: String,
    /// Things kept right here.
    pub items_here: i64,
    /// Things kept here or anywhere inside it.
    pub items_in_all: i64,
}

impl PlaceBrief {
    pub fn new(place: &Place) -> Self {
        let mut crumbs = place.ancestors.clone();
        crumbs.push(Crumb {
            id: place.id.clone(),
            name: place.name.clone(),
            kind: place.kind,
        });
        PlaceBrief {
            id: place.id.clone(),
            kind: place.kind.as_str().to_string(),
            name: place.name.clone(),
            path: path(&crumbs).unwrap_or_else(|| place.name.clone()),
            items_here: place.item_count,
            items_in_all: place.total_count,
        }
    }
}

/// What `search` found.
#[derive(Debug, Serialize, JsonSchema)]
pub struct Found {
    /// Best matches first.
    pub items: Vec<ItemBrief>,
    /// Places whose names match, like a room or a box.
    pub places: Vec<PlaceBrief>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct ItemList {
    /// The place they're in, when one was asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// How many there are, which can be more than are listed.
    pub total: usize,
    pub items: Vec<ItemBrief>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Places {
    /// The home's name.
    pub home: String,
    /// Every place in the home, each followed by what's inside it.
    pub places: Vec<PlaceBrief>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Warranties {
    /// The user's today, YYYY-MM-DD.
    pub today: String,
    pub from: String,
    pub to: String,
    /// Soonest first.
    pub items: Vec<ItemBrief>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Overview {
    /// The user's today, YYYY-MM-DD.
    pub today: String,
    /// How many things are in the inventory.
    pub items: i64,
    pub rooms: i64,
    /// What it's all worth, from the prices recorded in the main currency.
    pub total_value: String,
    /// Warranties that end in the next 90 days, soonest first.
    pub warranties_ending_soon: Vec<ItemBrief>,
    /// The latest things added, newest first.
    pub recently_added: Vec<ItemBrief>,
}

/// "Ground floor › Office › Desk": a place's path without the home, which
/// every place shares.
fn path(crumbs: &[Crumb]) -> Option<String> {
    let names: Vec<&str> = crumbs
        .iter()
        .filter(|c| c.kind != PlaceKind::Home)
        .map(|c| c.name.as_str())
        .collect();
    (!names.is_empty()).then(|| names.join(" › "))
}

/// An amount in cents as "1234.50 EUR".
pub(crate) fn money(cents: i64, currency: &str) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let cents = cents.unsigned_abs();
    format!("{sign}{}.{:02} {currency}", cents / 100, cents % 100)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn amounts_read_as_money() {
        assert_eq!(money(12999, "EUR"), "129.99 EUR");
        assert_eq!(money(5, "GBP"), "0.05 GBP");
        assert_eq!(money(-250, "USD"), "-2.50 USD");
    }

    #[test]
    fn paths_leave_the_home_out() {
        let crumb = |name: &str, kind| Crumb {
            id: name.into(),
            name: name.into(),
            kind,
        };
        assert_eq!(
            path(&[
                crumb("Home", PlaceKind::Home),
                crumb("Office", PlaceKind::Room),
                crumb("Desk", PlaceKind::Furniture),
            ])
            .as_deref(),
            Some("Office › Desk")
        );
        assert_eq!(path(&[crumb("Home", PlaceKind::Home)]), None);
    }
}
