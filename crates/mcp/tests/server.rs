//! The server as an AI app sees it: JSON-RPC messages, one per line, over a
//! pipe. Apps that predate the 2026-07-28 revision of MCP start with an
//! `initialize` handshake; newer ones send the protocol version with every
//! request instead. Both are tried.

use mathom_core::{ItemFilter, Store};
use mathom_mcp::OFF;
use serde_json::json;
use tempfile::TempDir;
mod app;

use app::*;

#[tokio::test]
async fn lists_six_tools_that_read_and_four_that_change() {
    let dir = library(false);
    let mut app = App::handshake(&dir).await;
    let reply = app.request("tools/list", json!({})).await;
    let tools = reply["result"]["tools"].as_array().unwrap();
    let mut names: Vec<&str> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    names.sort();
    assert_eq!(
        names,
        [
            "add_item",
            "add_renewal",
            "edit_item",
            "get_item",
            "list_items",
            "list_places",
            "move_item",
            "overview",
            "search",
            "warranties"
        ]
    );
    let changes = ["add_item", "add_renewal", "edit_item", "move_item"];
    for tool in tools {
        let changes = changes.contains(&tool["name"].as_str().unwrap());
        assert_eq!(tool["annotations"]["readOnlyHint"], !changes, "{tool}");
        assert_eq!(tool["inputSchema"]["type"], "object", "{tool}");
        assert_eq!(tool["outputSchema"]["type"], "object", "{tool}");
    }
}

#[tokio::test]
async fn says_how_to_turn_sharing_on_while_it_is_off() {
    let dir = library(false);
    let mut app = App::handshake(&dir).await;
    let result = app.call("search", json!({ "query": "camera" })).await;
    assert_eq!(result["isError"], true);
    assert_eq!(text(&result), OFF);
}

#[tokio::test]
async fn finds_things_and_where_they_are() {
    let dir = library(true);
    let mut app = App::handshake(&dir).await;
    let found = app.found("search", json!({ "query": "camera" })).await;
    let items = found["items"].as_array().unwrap();
    assert!(!items.is_empty(), "{found}");
    let camera = items
        .iter()
        .find(|i| {
            i["name"]
                .as_str()
                .unwrap()
                .to_lowercase()
                .contains("camera")
        })
        .unwrap();
    let place = camera["place"].as_str().unwrap();
    assert!(!place.starts_with("Home"), "{place}");

    let details = app.found("get_item", json!({ "id": camera["id"] })).await;
    assert_eq!(details["name"], camera["name"]);
    assert_eq!(details["place"], camera["place"]);
    assert!(
        details["added_on"].as_str().unwrap().len() == 10,
        "{details}"
    );

    let missing = app.call("get_item", json!({ "id": "nope" })).await;
    assert_eq!(missing["isError"], true);
    assert_eq!(text(&missing), "That item doesn't exist any more.");
}

#[tokio::test]
async fn lists_places_and_what_is_in_them() {
    let dir = library(true);
    let mut app = App::handshake(&dir).await;
    let home = app.found("list_places", json!({})).await;
    let places = home["places"].as_array().unwrap();
    assert!(places.iter().all(|p| p["kind"] != "home"));
    let room = places
        .iter()
        .filter(|p| p["kind"] == "room")
        .max_by_key(|p| p["items_in_all"].as_i64().unwrap())
        .unwrap();
    assert!(room["items_in_all"].as_i64().unwrap() > 0, "{room}");

    let list = app
        .found("list_items", json!({ "place_id": room["id"], "limit": 2 }))
        .await;
    assert_eq!(list["total"], room["items_in_all"]);
    assert_eq!(list["place"], room["path"]);
    assert!(list["items"].as_array().unwrap().len() <= 2);
    let all = app.found("list_items", json!({})).await;
    assert!(all["total"].as_i64().unwrap() >= room["items_in_all"].as_i64().unwrap());
}

#[tokio::test]
async fn finds_warranties_ending_and_ended() {
    let dir = library(true);
    let mut app = App::handshake(&dir).await;
    let soon = app.found("warranties", json!({})).await;
    assert_eq!(soon["today"], "2026-12-08");
    assert_eq!(soon["from"], "2026-12-08");
    assert_eq!(soon["to"], "2027-03-08");

    let ended = app
        .found(
            "warranties",
            json!({ "from": "2000-01-01", "to": "2026-12-07" }),
        )
        .await;
    for item in ended["items"].as_array().unwrap() {
        assert!(
            item["warranty_until"].as_str().unwrap() < "2026-12-08",
            "{item}"
        );
    }

    let wrong = app.call("warranties", json!({ "from": "next week" })).await;
    assert_eq!(wrong["isError"], true);
    assert!(text(&wrong).contains("YYYY-MM-DD"));
}

#[tokio::test]
async fn sums_up_the_library() {
    let dir = library(true);
    let mut app = App::handshake(&dir).await;
    let overview = app.found("overview", json!({})).await;
    assert_eq!(overview["today"], "2026-12-08");
    assert!(overview["items"].as_i64().unwrap() > 0);
    assert!(overview["total_value"].as_str().unwrap().ends_with(" EUR"));
}

#[tokio::test]
async fn cannot_see_what_is_in_the_vault() {
    let dir = library(true);
    let mut store = Store::open(dir.path()).unwrap();
    let before = store.items(&ItemFilter::default()).unwrap().len() as i64;
    let camera = store
        .search("camera")
        .unwrap()
        .items
        .into_iter()
        .next()
        .expect("the sample has a camera");
    let (mut vault, _recovery) = store.create_vault("copper kettle stairs").unwrap();
    store.move_into_vault(&mut vault, &camera.id).unwrap();
    drop(vault);

    let mut app = App::handshake(&dir).await;
    let found = app.found("search", json!({ "query": camera.name })).await;
    let ids: Vec<&str> = found["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_str().unwrap())
        .collect();
    assert!(!ids.contains(&camera.id.as_str()), "{found}");
    let gone = app.call("get_item", json!({ "id": camera.id })).await;
    assert_eq!(gone["isError"], true, "{gone}");
    let overview = app.found("overview", json!({})).await;
    assert_eq!(overview["items"], before - 1, "{overview}");
}

#[tokio::test]
async fn works_without_the_handshake_on_the_stateless_revision() {
    let dir = library(true);
    let mut app = App::stateless(&dir);
    let discover = app.request("server/discover", json!({})).await;
    let versions = discover["result"]["supportedVersions"].to_string();
    assert!(versions.contains("2026-07-28"), "{discover}");
    assert!(versions.contains("2025-11-25"), "{discover}");

    let found = app.found("search", json!({ "query": "camera" })).await;
    assert!(!found["items"].as_array().unwrap().is_empty(), "{found}");
}

#[tokio::test]
async fn says_when_there_is_no_library() {
    let dir = TempDir::new().unwrap();
    let mut app = App::handshake(&dir).await;
    let result = app.call("overview", json!({})).await;
    assert_eq!(result["isError"], true);
    assert!(text(&result).contains("no MATHOM library"), "{result}");
}
