use chrono::{Days, NaiveDate};
use rusqlite::params;

use crate::model::{ItemSummary, Overview};
use crate::{Result, Store};

/// How far ahead "ending soon" looks.
pub const ENDING_SOON_DAYS: u64 = 90;

impl Store {
    /// Everything the home screen shows, in one call.
    pub fn overview(&self, today: NaiveDate) -> Result<Overview> {
        let index = self.place_index()?;
        let currency = self.currency()?;
        let item_count: i64 = self
            .conn
            .query_row("SELECT count(*) FROM items", [], |r| r.get(0))?;
        let room_count: i64 =
            self.conn
                .query_row("SELECT count(*) FROM places WHERE kind = 'room'", [], |r| {
                    r.get(0)
                })?;
        let total_value_cents: i64 = self.conn.query_row(
            "SELECT coalesce(sum(price_cents), 0) FROM items WHERE currency IS NULL OR currency = ?1",
            [&currency],
            |r| r.get(0),
        )?;
        let until = today
            .checked_add_days(Days::new(ENDING_SOON_DAYS))
            .unwrap_or(today);
        let ending_soon = self.query_summaries(
            &index,
            "WHERE i.warranty_until BETWEEN ?1 AND ?2 ORDER BY i.warranty_until, i.name LIMIT 5",
            params![
                today.format("%Y-%m-%d").to_string(),
                until.format("%Y-%m-%d").to_string()
            ],
        )?;
        let recent = self.query_summaries(&index, "ORDER BY i.created_at DESC LIMIT 5", [])?;
        Ok(Overview {
            item_count,
            room_count,
            total_value_cents,
            currency,
            ending_soon,
            recent,
            sample: self.is_sample()?,
        })
    }

    /// Items whose warranty ends between `from` and `until`, both included,
    /// soonest first.
    pub fn warranties_ending(&self, from: NaiveDate, until: NaiveDate) -> Result<Vec<ItemSummary>> {
        let index = self.place_index()?;
        self.query_summaries(
            &index,
            "WHERE i.warranty_until BETWEEN ?1 AND ?2 ORDER BY i.warranty_until, i.name COLLATE NOCASE",
            params![
                from.format("%Y-%m-%d").to_string(),
                until.format("%Y-%m-%d").to_string()
            ],
        )
    }
}
