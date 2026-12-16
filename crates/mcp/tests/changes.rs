//! The tools that change the library, as an AI app sees them: refused
//! until the user turns Changes on, then made at once and kept for MATHOM
//! to show and undo, under the app's own name.

mod app;

use app::*;
use mathom_core::{ChangeKind, ItemFilter, Store};
use mathom_mcp::{CHANGES_OFF, OFF};
use serde_json::{Value, json};
use tempfile::TempDir;

/// The sample home, shared, with Changes on or off.
fn changeable(on: bool) -> TempDir {
    let dir = library(true);
    Store::open(dir.path())
        .unwrap()
        .set_lets_ai_apps_change(on)
        .unwrap();
    dir
}

fn store(dir: &TempDir) -> Store {
    Store::open(dir.path()).unwrap()
}

fn place(dir: &TempDir, name: &str) -> String {
    store(dir)
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == name)
        .unwrap()
        .id
}

fn item(dir: &TempDir, name: &str) -> String {
    store(dir)
        .items(&ItemFilter::default())
        .unwrap()
        .into_iter()
        .find(|i| i.name == name)
        .unwrap()
        .id
}

async fn refused(app: &mut App, tool: &str, arguments: Value) -> String {
    let result = app.call(tool, arguments).await;
    assert_eq!(result["isError"], true, "{result}");
    text(&result).to_string()
}

#[tokio::test]
async fn says_how_to_turn_changes_on_while_they_are_off() {
    let dir = changeable(false);
    let mut app = App::handshake(&dir).await;
    let args = json!({ "name": "Laser measure", "why": "You bought it today." });
    assert_eq!(
        refused(&mut app, "add_item", args.clone()).await,
        CHANGES_OFF
    );

    // Without sharing, nothing at all.
    let mut s = store(&dir);
    s.set_lets_ai_apps_change(true).unwrap();
    s.set_shares_with_ai_apps(false).unwrap();
    assert_eq!(refused(&mut app, "add_item", args).await, OFF);
    assert!(s.ai_changes(today()).unwrap().is_empty());
}

#[tokio::test]
async fn adds_a_thing_under_the_apps_name() {
    let dir = changeable(true);
    let mut app = App::handshake_as(&dir, "claude-ai").await;
    let tools_box = place(&dir, "Tools box");
    let done = app
        .found(
            "add_item",
            json!({
                "name": "Laser measure",
                "place_id": tools_box,
                "price": "89,90",
                "bought_on": "2026-12-08",
                "bought_from": "Hardware shop",
                "tags": ["Tools"],
                "why": "You bought it today."
            }),
        )
        .await;
    assert_eq!(
        done["said"],
        "Added Laser measure to MATHOM. The user can undo it in MATHOM."
    );
    let price = done["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["label"] == "Price")
        .unwrap();
    assert_eq!(price["after"], "89.90 EUR");

    let found = app.found("get_item", json!({ "id": done["id"] })).await;
    assert_eq!(found["place"], "Garage › Shelf unit › Tools box");
    let changes = store(&dir).ai_changes(today()).unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].app, "Claude");
    assert_eq!(changes[0].why, "You bought it today.");
}

#[tokio::test]
async fn moves_and_edits_only_what_was_asked() {
    let dir = changeable(true);
    let mut app = App::handshake_as(&dir, "cursor-vscode").await;
    let projector = item(&dir, "Projector");
    let moved = app
        .found(
            "move_item",
            json!({ "id": projector, "place_id": place(&dir, "Wardrobe"), "why": "You moved it." }),
        )
        .await;
    assert_eq!(
        moved["said"],
        "Moved Projector to Bedroom › Wardrobe. The user can undo it in MATHOM."
    );

    let drill = item(&dir, "Cordless drill");
    let before = store(&dir).item(&drill).unwrap();
    assert!(before.notes.is_some());
    app.found(
        "edit_item",
        json!({ "id": drill, "warranty_until": "2028-06-30", "notes": "", "why": "Registered." }),
    )
    .await;
    let after = store(&dir).item(&drill).unwrap();
    assert_eq!(after.summary.warranty_until.as_deref(), Some("2028-06-30"));
    assert_eq!(after.notes, None, "\"\" clears");
    assert_eq!(after.serial, before.serial, "left out stays");
    assert_eq!(after.summary.tags, before.summary.tags);

    let changes = store(&dir).ai_changes(today()).unwrap();
    let kinds: Vec<_> = changes.iter().map(|c| c.kind).collect();
    assert_eq!(kinds, [ChangeKind::EditItem, ChangeKind::MoveItem]);
    assert!(changes.iter().all(|c| c.app == "Cursor"));
}

#[tokio::test]
async fn adds_a_renewal_for_a_thing() {
    let dir = changeable(true);
    let mut app = App::stateless(&dir);
    let done = app
        .found(
            "add_renewal",
            json!({
                "name": "Bike insurance",
                "kind": "insurance",
                "date": "2027-03-03",
                "verb": "renews",
                "every_n": 1,
                "every_unit": "year",
                "item_id": item(&dir, "Road bike"),
                "why": "It renews every 3 March."
            }),
        )
        .await;
    assert_eq!(done["name"], "Bike insurance");
    let renewal = store(&dir)
        .renewal(done["id"].as_str().unwrap(), today())
        .unwrap();
    assert_eq!(renewal.item_name.as_deref(), Some("Road bike"));
    assert_eq!(renewal.remind_days, 30);
    assert_eq!(store(&dir).ai_changes(today()).unwrap()[0].app, "test-app");
}

#[tokio::test]
async fn says_what_is_wrong_and_changes_nothing() {
    let dir = changeable(true);
    let mut app = App::handshake(&dir).await;
    let drill = item(&dir, "Cordless drill");
    let cases = [
        (
            "add_item",
            json!({ "name": "Kettle", "price": "cheap", "why": "New." }),
        ),
        ("add_item", json!({ "name": "Kettle", "why": "  " })),
        (
            "add_item",
            json!({ "name": "Kettle", "place_id": "nowhere", "why": "New." }),
        ),
        (
            "edit_item",
            json!({ "id": "nothing", "serial": "X", "why": "Fix." }),
        ),
        (
            "edit_item",
            json!({ "id": drill, "bought_on": "last week", "why": "Fix." }),
        ),
        (
            "move_item",
            json!({ "id": drill, "place_id": "nowhere", "why": "Moved." }),
        ),
        (
            "add_renewal",
            json!({ "name": "TV licence", "kind": "home", "date": "2027-01-01",
            "verb": "renews", "every_n": 1, "why": "Yearly." }),
        ),
    ];
    for (tool, args) in cases {
        let said = refused(&mut app, tool, args.clone()).await;
        assert!(!said.is_empty(), "{tool} {args}");
    }
    assert!(store(&dir).ai_changes(today()).unwrap().is_empty());
}
