//! Changes AI apps make through `mathom mcp`, once Changes is turned on in
//! Settings: things added, moved or edited, and renewals added. They can't
//! delete anything, and never see the vault. Each change is kept for
//! [`KEPT_DAYS`] with what it replaced, the app that made it and the app's
//! reason, so MATHOM can show it and undo it.

mod fields;
mod undo;

pub use undo::BatchUndone;

use chrono::{DateTime, Duration, NaiveDate, Utc};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::store::{new_id, now};
use crate::{Error, Item, ItemInput, RenewalInput, Result, Store};

/// How long changes are kept to show and undo.
pub const KEPT_DAYS: i64 = 30;

/// Changes from one app less than this far apart are one batch, undone
/// together. Apps don't say which chat a change came from.
pub const BATCH_GAP_MINUTES: i64 = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ChangeKind {
    AddItem,
    MoveItem,
    EditItem,
    AddRenewal,
}

impl ChangeKind {
    fn as_str(self) -> &'static str {
        match self {
            ChangeKind::AddItem => "add_item",
            ChangeKind::MoveItem => "move_item",
            ChangeKind::EditItem => "edit_item",
            ChangeKind::AddRenewal => "add_renewal",
        }
    }

    fn parse(text: &str) -> Result<Self> {
        Ok(match text {
            "add_item" => ChangeKind::AddItem,
            "move_item" => ChangeKind::MoveItem,
            "edit_item" => ChangeKind::EditItem,
            "add_renewal" => ChangeKind::AddRenewal,
            _ => return Err(Error::invalid(format!("Unknown change \"{text}\"."))),
        })
    }
}

/// One field as it was and as the change left it. `before` is empty for a
/// thing that's new, and `after` for a field that was cleared.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FieldChange {
    pub label: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// A change an AI app made, as MATHOM shows it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiChange {
    pub id: String,
    /// The app, as it names itself, like "Claude".
    pub app: String,
    /// Changes the app made close together share one.
    pub batch: String,
    pub kind: ChangeKind,
    /// The item or renewal it made or changed.
    pub target_id: String,
    pub name: String,
    /// The app's reason, in its own words.
    pub why: String,
    pub fields: Vec<FieldChange>,
    /// Where the thing is after the change, or the renewal is kept.
    pub place_id: Option<String>,
    /// Where a moved or edited thing was before.
    pub was_place_id: Option<String>,
    pub undone: bool,
    pub made_at: String,
    pub undone_at: Option<String>,
}

/// What an AI app asks for.
#[derive(Debug, Clone)]
pub enum Asked {
    /// A new thing.
    AddItem(ItemInput),
    /// A thing as it should be from now on: moved, edited, or both.
    ChangeItem {
        id: String,
        input: ItemInput,
    },
    AddRenewal(RenewalInput),
}

/// A change as made, before it's kept.
struct Made {
    kind: ChangeKind,
    target_id: String,
    name: String,
    fields: Vec<FieldChange>,
    place_id: Option<String>,
    was_place_id: Option<String>,
    before: Option<String>,
    stamp: String,
    was_stamp: Option<String>,
}

impl Store {
    /// Whether AI apps may change the library, on top of reading it. Off
    /// until it's turned on in Settings.
    pub fn lets_ai_apps_change(&self) -> Result<bool> {
        let value: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'ai_changes'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(value.as_deref() == Some("on"))
    }

    pub fn set_lets_ai_apps_change(&mut self, on: bool) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('ai_changes', ?1)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [if on { "on" } else { "off" }],
        )?;
        Ok(())
    }

    /// Makes a change `app` asked for, and keeps it to show and undo.
    pub fn make_ai_change(
        &mut self,
        app: &str,
        why: &str,
        asked: Asked,
        today: NaiveDate,
    ) -> Result<AiChange> {
        if !self.shares_with_ai_apps()? || !self.lets_ai_apps_change()? {
            return Err(Error::invalid("AI apps can't change this library."));
        }
        let why = why.trim();
        if why.is_empty() {
            return Err(Error::invalid(
                "Say why, in a few words, for the user to see.",
            ));
        }
        let made = self.make(asked, today)?;
        let id = new_id();
        let made_at = now();
        let batch = self.batch_for(app, &made_at)?.unwrap_or_else(|| id.clone());
        self.conn.execute(
            "INSERT INTO ai_changes (id, app, batch, kind, target_id, name, why, fields,
                place_id, was_place_id, before, stamp, was_stamp, state, made_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'made', ?14)",
            params![
                id,
                app,
                batch,
                made.kind.as_str(),
                made.target_id,
                made.name,
                why,
                serde_json::to_string(&made.fields)?,
                made.place_id,
                made.was_place_id,
                made.before,
                made.stamp,
                made.was_stamp,
                made_at
            ],
        )?;
        self.ai_change(&id)
    }

    /// Makes the change itself, and says what it did.
    fn make(&mut self, asked: Asked, today: NaiveDate) -> Result<Made> {
        let currency = self.currency()?;
        Ok(match asked {
            Asked::AddItem(input) => {
                let item = self.create_item(input)?;
                Made {
                    kind: ChangeKind::AddItem,
                    fields: fields::added(&item, &currency),
                    target_id: item.summary.id,
                    name: item.summary.name,
                    place_id: item.summary.place_id,
                    was_place_id: None,
                    before: None,
                    stamp: item.updated_at,
                    was_stamp: None,
                }
            }
            Asked::ChangeItem { id, input } => {
                let was = self.item(&id)?;
                let before = serde_json::to_string(&input_of(&was))?;
                let after = self.update_item(&id, input)?;
                let fields = fields::changed(&was, &after, &currency);
                if fields.is_empty() {
                    return Err(Error::invalid("Nothing to change: it's like that already."));
                }
                let kind = if fields::only_moved(&fields) {
                    ChangeKind::MoveItem
                } else {
                    ChangeKind::EditItem
                };
                Made {
                    kind,
                    fields,
                    target_id: id,
                    name: after.summary.name,
                    place_id: after.summary.place_id,
                    was_place_id: was.summary.place_id,
                    before: Some(before),
                    stamp: after.updated_at,
                    was_stamp: Some(was.updated_at),
                }
            }
            Asked::AddRenewal(input) => {
                let renewal = self.create_renewal(input, today)?;
                let place_id = match (&renewal.place_id, &renewal.item_id) {
                    (Some(place), _) => Some(place.clone()),
                    (None, Some(item)) => self.item(item)?.summary.place_id,
                    (None, None) => None,
                };
                Made {
                    kind: ChangeKind::AddRenewal,
                    fields: fields::renewal(&renewal),
                    stamp: self.renewal_stamp(&renewal.id)?.unwrap_or_default(),
                    target_id: renewal.id,
                    name: renewal.name,
                    place_id,
                    was_place_id: None,
                    before: None,
                    was_stamp: None,
                }
            }
        })
    }

    /// The batch a change made at `at` joins: the app's last one, if that
    /// was made less than [`BATCH_GAP_MINUTES`] before.
    fn batch_for(&self, app: &str, at: &str) -> Result<Option<String>> {
        let last: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT batch, made_at FROM ai_changes WHERE app = ?1
                 ORDER BY made_at DESC LIMIT 1",
                [app],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(last.and_then(|(batch, made_at)| {
            let gap = time(at)? - time(&made_at)?;
            (gap < Duration::minutes(BATCH_GAP_MINUTES)).then_some(batch)
        }))
    }

    pub fn ai_change(&self, id: &str) -> Result<AiChange> {
        self.conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM ai_changes WHERE id = ?1"),
                [id],
                read_change,
            )
            .optional()?
            .ok_or(Error::NotFound("change"))?
    }

    /// What AI apps changed in the last [`KEPT_DAYS`], newest first.
    pub fn ai_changes(&self, today: NaiveDate) -> Result<Vec<AiChange>> {
        let since = (today - Duration::days(KEPT_DAYS))
            .format("%Y-%m-%d")
            .to_string();
        let mut statement = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM ai_changes WHERE made_at >= ?1 ORDER BY made_at DESC, id DESC"
        ))?;
        let rows = statement.query_map([since], read_change)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row??);
        }
        Ok(out)
    }

    /// Forgets changes older than [`KEPT_DAYS`]; they can't be undone after.
    pub fn forget_old_ai_changes(&mut self, today: NaiveDate) -> Result<usize> {
        let since = (today - Duration::days(KEPT_DAYS))
            .format("%Y-%m-%d")
            .to_string();
        Ok(self
            .conn
            .execute("DELETE FROM ai_changes WHERE made_at < ?1", [since])?)
    }
}

/// Deletes what the library holds in words about an item: its row, its
/// search entry and what AI apps changed on it. Moving an item into the
/// vault does this, so nothing readable about it stays outside.
pub(crate) fn forget_item(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM items WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM item_search WHERE item_id = ?1", [id])?;
    conn.execute("DELETE FROM ai_changes WHERE target_id = ?1", [id])?;
    Ok(())
}

const COLUMNS: &str = "id, app, batch, kind, target_id, name, why, fields, state, made_at,
    undone_at, place_id, was_place_id";

fn read_change(row: &Row<'_>) -> rusqlite::Result<Result<AiChange>> {
    let kind: String = row.get(3)?;
    let fields: String = row.get(7)?;
    let state: String = row.get(8)?;
    let build = |kind: ChangeKind, fields: Vec<FieldChange>| -> rusqlite::Result<AiChange> {
        Ok(AiChange {
            id: row.get(0)?,
            app: row.get(1)?,
            batch: row.get(2)?,
            kind,
            target_id: row.get(4)?,
            name: row.get(5)?,
            why: row.get(6)?,
            fields,
            place_id: row.get(11)?,
            was_place_id: row.get(12)?,
            undone: state == "undone",
            made_at: row.get(9)?,
            undone_at: row.get(10)?,
        })
    };
    let kind = match ChangeKind::parse(&kind) {
        Ok(kind) => kind,
        Err(error) => return Ok(Err(error)),
    };
    let fields = match serde_json::from_str(&fields) {
        Ok(fields) => fields,
        Err(error) => return Ok(Err(error.into())),
    };
    build(kind, fields).map(Ok)
}

fn time(text: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(text)
        .ok()
        .map(|t| t.with_timezone(&Utc))
}

/// An item as the form would send it back, to put it back as it was.
fn input_of(item: &Item) -> ItemInput {
    let s = &item.summary;
    ItemInput {
        name: s.name.clone(),
        place_id: s.place_id.clone(),
        price_cents: s.price_cents,
        currency: s.currency.clone(),
        purchased_on: s.purchased_on.clone(),
        purchased_from: item.purchased_from.clone(),
        serial: item.serial.clone(),
        warranty_until: s.warranty_until.clone(),
        notes: item.notes.clone(),
        tags: s.tags.clone(),
        fields: item.fields.clone(),
    }
}
