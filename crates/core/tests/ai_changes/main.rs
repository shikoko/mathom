//! What AI apps change through `mathom mcp`: made at once, kept with what
//! they replaced, and undone without losing what was changed since.

mod made;
mod undo;

use chrono::NaiveDate;
use mathom_core::{
    Asked, ChangeKind, Every, EveryUnit, ItemFilter, ItemInput, RenewalInput, RenewalKind,
    RenewalVerb, Store,
};
use tempfile::TempDir;

pub fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
}

/// The sample home, shared with AI apps that may change it.
pub fn library() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    store.set_shares_with_ai_apps(true).unwrap();
    store.set_lets_ai_apps_change(true).unwrap();
    (dir, store)
}

pub fn place(store: &Store, name: &str) -> String {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == name)
        .unwrap_or_else(|| panic!("no place called {name}"))
        .id
}

pub fn item(store: &Store, name: &str) -> mathom_core::Item {
    let id = store
        .items(&ItemFilter::default())
        .unwrap()
        .into_iter()
        .find(|i| i.name == name)
        .unwrap_or_else(|| panic!("no item called {name}"))
        .id;
    store.item(&id).unwrap()
}

pub fn input(item: &mathom_core::Item) -> ItemInput {
    ItemInput {
        name: item.summary.name.clone(),
        place_id: item.summary.place_id.clone(),
        price_cents: item.summary.price_cents,
        currency: item.summary.currency.clone(),
        purchased_on: item.summary.purchased_on.clone(),
        purchased_from: item.purchased_from.clone(),
        serial: item.serial.clone(),
        warranty_until: item.summary.warranty_until.clone(),
        notes: item.notes.clone(),
        tags: item.summary.tags.clone(),
        fields: item.fields.clone(),
    }
}

pub fn laser_measure(store: &Store) -> ItemInput {
    ItemInput {
        name: "Laser measure".into(),
        place_id: Some(place(store, "Tools box")),
        price_cents: Some(8900),
        purchased_on: Some("2026-12-16".into()),
        purchased_from: Some("Hardware shop".into()),
        tags: vec!["Tools".into()],
        ..ItemInput::default()
    }
}

/// Moves the projector to the wardrobe, for `app`.
pub fn move_projector(store: &mut Store, app: &str) -> mathom_core::AiChange {
    let projector = item(store, "Projector");
    let mut moved = input(&projector);
    moved.place_id = Some(place(store, "Wardrobe"));
    let asked = Asked::ChangeItem {
        id: projector.summary.id.clone(),
        input: moved,
    };
    store
        .make_ai_change(app, "You moved it.", asked, today())
        .unwrap()
}
