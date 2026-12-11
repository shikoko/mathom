use std::collections::HashMap;

use chrono::{Days, NaiveDate};
use rusqlite::params;
use serde::Serialize;
use ts_rs::TS;

use crate::model::ItemSummary;
use crate::store::PlaceIndex;
use crate::{Result, Store};

/// How far back the warranties widget still shows one that ended.
pub const ENDED_DAYS: u64 = 90;
/// How far ahead it looks.
pub const AHEAD_DAYS: u64 = 365;
/// Things with a photo that Rediscover turns through in a day.
pub const REDISCOVER: usize = 24;
/// Things named for each kind of gap, newest first.
pub const GAP_EXAMPLES: usize = 3;

/// What the Home widgets show, worked out from the whole library at once.
#[derive(Debug, Clone, Serialize, TS)]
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

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RoomStats {
    pub id: String,
    pub count: i64,
    /// Prices in the library's currency, added up.
    pub value_cents: i64,
    pub without_photo: i64,
}

/// A detail things can be missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum GapKind {
    Photo,
    Receipt,
    Price,
    Place,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Gap {
    pub kind: GapKind,
    pub missing: i64,
    /// The newest few things missing it.
    pub some: Vec<ItemSummary>,
}

/// Prices in the library's currency, added up: all of them, those with a
/// receipt to prove them, and those still under warranty.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ValueStats {
    pub total_cents: i64,
    pub with_receipt_cents: i64,
    pub under_warranty_cents: i64,
}

/// A file that proves a purchase: labelled a receipt, or named like one.
const IS_RECEIPT: &str =
    "EXISTS (SELECT 1 FROM attachments a WHERE a.item_id = i.id AND a.kind = 'file'
    AND (lower(coalesce(a.label, '')) IN ('receipt', 'invoice')
         OR lower(a.file_name) LIKE '%receipt%' OR lower(a.file_name) LIKE '%invoice%'))";
const HAS_PHOTO: &str =
    "EXISTS (SELECT 1 FROM attachments a WHERE a.item_id = i.id AND a.kind = 'photo')";

/// One thing, as much as the figures need.
struct Row {
    id: String,
    place_id: Option<String>,
    /// Its price, when it's in the library's currency.
    value: i64,
    priced: bool,
    photo: bool,
    receipt: bool,
    warranty_until: Option<String>,
}

impl Store {
    /// The figures the Home widgets show, worked out in one go.
    pub fn home_stats(&self, today: NaiveDate) -> Result<HomeStats> {
        let index = self.place_index()?;
        let currency = self.currency()?;
        let day = |d: NaiveDate| d.format("%Y-%m-%d").to_string();
        let today_s = day(today);

        let mut stmt = self.conn.prepare(&format!(
            "SELECT i.id, i.place_id, i.price_cents, i.currency, i.warranty_until,
                    {HAS_PHOTO}, {IS_RECEIPT}
             FROM items i"
        ))?;
        let rows = stmt
            .query_map([], |r| {
                let price: Option<i64> = r.get(2)?;
                let own: Option<String> = r.get(3)?;
                let counts = own.as_deref().is_none_or(|c| c == currency);
                Ok(Row {
                    id: r.get(0)?,
                    place_id: r.get(1)?,
                    value: if counts { price.unwrap_or(0) } else { 0 },
                    priced: price.is_some(),
                    photo: r.get(5)?,
                    receipt: r.get(6)?,
                    warranty_until: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        // Rooms, with everything inside them at any depth.
        let mut rooms: Vec<RoomStats> = index
            .tree_order()
            .into_iter()
            .filter(|id| {
                index
                    .get(id)
                    .is_some_and(|p| p.kind == crate::PlaceKind::Room)
            })
            .map(|id| RoomStats {
                id,
                count: 0,
                value_cents: 0,
                without_photo: 0,
            })
            .collect();
        let at: HashMap<String, usize> = rooms
            .iter()
            .enumerate()
            .map(|(n, r)| (r.id.clone(), n))
            .collect();
        for row in &rows {
            let room = row.place_id.as_deref().and_then(|p| index.room_of(p));
            if let Some(&n) = room.as_ref().and_then(|r| at.get(r)) {
                let stats = &mut rooms[n];
                stats.count += 1;
                stats.value_cents += row.value;
                stats.without_photo += i64::from(!row.photo);
            }
        }

        let under_warranty = |row: &Row| {
            row.warranty_until
                .as_deref()
                .is_some_and(|w| w >= today_s.as_str())
        };
        let value = ValueStats {
            total_cents: rows.iter().map(|r| r.value).sum(),
            with_receipt_cents: rows.iter().filter(|r| r.receipt).map(|r| r.value).sum(),
            under_warranty_cents: rows
                .iter()
                .filter(|r| under_warranty(r))
                .map(|r| r.value)
                .sum(),
        };

        let from = today
            .checked_sub_days(Days::new(ENDED_DAYS))
            .unwrap_or(today);
        let to = today
            .checked_add_days(Days::new(AHEAD_DAYS))
            .unwrap_or(today);
        let warranties = self.query_summaries(
            &index,
            "WHERE i.warranty_until BETWEEN ?1 AND ?2 ORDER BY i.warranty_until, i.name COLLATE NOCASE",
            params![day(from), day(to)],
        )?;

        // The same few photos all day, a different few the next.
        let mut photographed: Vec<&Row> = rows.iter().filter(|r| r.photo).collect();
        photographed.sort_by_key(|r| shuffle(&r.id, &today_s));
        let picked: Vec<String> = photographed
            .iter()
            .take(REDISCOVER)
            .map(|r| r.id.clone())
            .collect();
        let mut photos = self.summaries_of(&index, &picked)?;
        photos.sort_by_key(|s| picked.iter().position(|id| *id == s.id));

        let gaps = vec![
            self.gap(
                &index,
                GapKind::Photo,
                rows.iter().filter(|r| !r.photo).count(),
                &format!("NOT {HAS_PHOTO}"),
            )?,
            self.gap(
                &index,
                GapKind::Receipt,
                rows.iter().filter(|r| !r.receipt).count(),
                &format!("NOT {IS_RECEIPT}"),
            )?,
            self.gap(
                &index,
                GapKind::Price,
                rows.iter().filter(|r| !r.priced).count(),
                "i.price_cents IS NULL",
            )?,
            self.gap(
                &index,
                GapKind::Place,
                rows.iter().filter(|r| r.place_id.is_none()).count(),
                "i.place_id IS NULL",
            )?,
        ];

        Ok(HomeStats {
            currency,
            item_count: rows.len() as i64,
            rooms,
            warranties,
            photos,
            gaps,
            value,
        })
    }

    fn gap(&self, index: &PlaceIndex, kind: GapKind, missing: usize, filter: &str) -> Result<Gap> {
        let some = self.query_summaries(
            index,
            &format!("WHERE {filter} ORDER BY i.created_at DESC LIMIT {GAP_EXAMPLES}"),
            [],
        )?;
        Ok(Gap {
            kind,
            missing: missing as i64,
            some,
        })
    }

    fn summaries_of(&self, index: &PlaceIndex, ids: &[String]) -> Result<Vec<ItemSummary>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let ids = serde_json::to_string(ids)?;
        self.query_summaries(
            index,
            "WHERE i.id IN (SELECT value FROM json_each(?1))",
            [ids],
        )
    }
}

/// A stable number from an id and a day (FNV-1a), to put things in an order
/// that holds for the day.
fn shuffle(id: &str, day: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in day.bytes().chain(id.bytes()) {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}
