//! Sample data for development builds and tests. The same file feeds the
//! browser preview in `src/lib/api/mock.ts`, so both show the same home.
//! The app itself never offers it: a new library starts empty.

use std::collections::HashMap;

use chrono::{Duration, NaiveDate, SecondsFormat, Utc};
use rusqlite::{Connection, params};
use serde::Deserialize;

use crate::items::{insert_item, validate};
use crate::model::{ItemField, ItemInput, PlaceKind};
use crate::places::insert_place;
use crate::store::{PlaceIndex, new_id};
use crate::{Error, Result, Store};

const SAMPLE: &str = include_str!("../../../seed/sample.json");

#[derive(Deserialize)]
struct Sample {
    currency: String,
    rooms: Vec<SampleRoom>,
    items: Vec<SampleItem>,
}

#[derive(Deserialize)]
struct SampleRoom {
    name: String,
    rect: [f64; 4],
    #[serde(default)]
    places: Vec<SamplePlace>,
}

#[derive(Deserialize)]
struct SamplePlace {
    name: String,
    kind: PlaceKind,
    pin: Option<[f64; 2]>,
    #[serde(default)]
    places: Vec<SamplePlace>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SampleItem {
    name: String,
    /// Place names from the room down, joined with "/".
    place: String,
    price: Option<f64>,
    bought: Option<String>,
    from: Option<String>,
    serial: Option<String>,
    /// Days from today; negative means it already ended.
    warranty_in_days: Option<i64>,
    #[serde(default)]
    tags: Vec<String>,
    notes: Option<String>,
    #[serde(default)]
    fields: Vec<ItemField>,
    added_days_ago: i64,
}

impl Store {
    /// Fills an empty library with a sample home. Leaves a library that has
    /// any rooms or items alone and returns `false`.
    pub fn seed_sample(&mut self, today: NaiveDate) -> Result<bool> {
        let existing: i64 = self.conn.query_row(
            "SELECT (SELECT count(*) FROM items) + (SELECT count(*) FROM places WHERE kind <> 'home')",
            [],
            |r| r.get(0),
        )?;
        if existing > 0 {
            return Ok(false);
        }
        let sample: Sample = serde_json::from_str(SAMPLE)?;
        let home_id: String = self.conn.query_row(
            "SELECT id FROM places WHERE kind = 'home' ORDER BY position LIMIT 1",
            [],
            |r| r.get(0),
        )?;

        let tx = self.conn.transaction()?;
        let mut ids: HashMap<String, String> = HashMap::new();
        for (position, room) in sample.rooms.iter().enumerate() {
            let [x, y, w, h] = room.rect;
            let id = insert_place(
                &tx,
                Some(&home_id),
                PlaceKind::Room,
                &room.name,
                position as i64,
                [Some(x), Some(y), Some(w), Some(h)],
            )?;
            insert_children(&tx, &id, &room.name, &room.places, &mut ids)?;
            ids.insert(room.name.clone(), id);
        }
        tx.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('currency', ?1)",
            params![sample.currency],
        )?;

        let index = PlaceIndex::load(&tx)?;
        let now = Utc::now();
        for (n, item) in sample.items.into_iter().enumerate() {
            let place_id = ids.get(&item.place).cloned().ok_or_else(|| {
                Error::invalid(format!("The sample place {} is missing.", item.place))
            })?;
            let warranty_until = item.warranty_in_days.map(|days| {
                (today + Duration::days(days))
                    .format("%Y-%m-%d")
                    .to_string()
            });
            let input = ItemInput {
                name: item.name,
                place_id: Some(place_id),
                price_cents: item.price.map(|p| (p * 100.0).round() as i64),
                currency: None,
                purchased_on: item.bought,
                purchased_from: item.from,
                serial: item.serial,
                warranty_until,
                notes: item.notes,
                tags: item.tags,
                fields: item.fields,
            };
            let clean = validate(input, &index)?;
            let created_at =
                (now - Duration::days(item.added_days_ago) - Duration::minutes(n as i64))
                    .to_rfc3339_opts(SecondsFormat::Millis, true);
            insert_item(&tx, &index, &clean, &new_id(), &created_at)?;
        }
        tx.commit()?;
        Ok(true)
    }
}

fn insert_children(
    conn: &Connection,
    parent_id: &str,
    parent_path: &str,
    places: &[SamplePlace],
    ids: &mut HashMap<String, String>,
) -> Result<()> {
    for (position, place) in places.iter().enumerate() {
        let plan = match place.pin {
            Some([x, y]) => [Some(x), Some(y), None, None],
            None => [None; 4],
        };
        let id = insert_place(
            conn,
            Some(parent_id),
            place.kind,
            &place.name,
            position as i64,
            plan,
        )?;
        let path = format!("{parent_path}/{}", place.name);
        insert_children(conn, &id, &path, &place.places, ids)?;
        ids.insert(path, id);
    }
    Ok(())
}
