//! Keeping renewals, and listing them with the warranties kept on items.

use chrono::{Days, Months, NaiveDate};
use rusqlite::{OptionalExtension, Row, params};

use super::{
    Every, EveryUnit, FROM_ITEM, Renewal, RenewalInput, RenewalKind, RenewalVerb,
    WARRANTY_SHOWN_DAYS,
};
use crate::store::{PlaceIndex, clean, new_id, now};
use crate::{Error, Result, Store};

const DAY: &str = "%Y-%m-%d";

const COLUMNS: &str = "r.id, r.name, r.kind, r.date, r.verb, r.every_n, r.every_unit,
    r.remind_days, r.place_id, r.item_id, i.name, r.note, r.renewed_on, r.snoozed_until";

pub(crate) fn day(value: &str, what: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(value.trim(), DAY)
        .map_err(|_| Error::invalid(format!("The {what} should look like 2027-02-12.")))
}

/// The date after `date`, when it comes round `every`.
pub fn next_date(date: NaiveDate, every: Every) -> NaiveDate {
    let months = match every.unit {
        EveryUnit::Month => every.n,
        EveryUnit::Year => every.n.saturating_mul(12),
    };
    date.checked_add_months(Months::new(months)).unwrap_or(date)
}

fn kind_text(kind: RenewalKind) -> &'static str {
    match kind {
        RenewalKind::Documents => "documents",
        RenewalKind::Insurance => "insurance",
        RenewalKind::Subscriptions => "subscriptions",
        RenewalKind::Car => "car",
        RenewalKind::Home => "home",
        RenewalKind::Warranties => "warranties",
    }
}

fn verb_text(verb: RenewalVerb) -> &'static str {
    match verb {
        RenewalVerb::Ends => "ends",
        RenewalVerb::Renews => "renews",
        RenewalVerb::Due => "due",
    }
}

fn from_text<T: serde::de::DeserializeOwned>(text: String) -> rusqlite::Result<T> {
    serde_json::from_value(serde_json::Value::String(text)).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e))
    })
}

fn read(row: &Row, index: &PlaceIndex) -> rusqlite::Result<Renewal> {
    let place_id: Option<String> = row.get(8)?;
    let every = match (
        row.get::<_, Option<u32>>(5)?,
        row.get::<_, Option<String>>(6)?,
    ) {
        (Some(n), Some(unit)) => Some(Every {
            n,
            unit: from_text(unit)?,
        }),
        _ => None,
    };
    Ok(Renewal {
        id: row.get(0)?,
        name: row.get(1)?,
        kind: from_text(row.get(2)?)?,
        date: row.get(3)?,
        verb: from_text(row.get(4)?)?,
        every,
        remind_days: row.get(7)?,
        place_path: place_id
            .as_deref()
            .map(|id| index.path(id))
            .unwrap_or_default(),
        place_id,
        item_id: row.get(9)?,
        item_name: row.get(10)?,
        note: row.get(11)?,
        renewed_on: row.get(12)?,
        snoozed_until: row.get(13)?,
        from_item: false,
        files: Vec::new(),
    })
}

/// A checked renewal, ready to keep.
struct Clean {
    name: String,
    input: RenewalInput,
}

fn validate(input: RenewalInput, store: &Store, index: &PlaceIndex) -> Result<Clean> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(Error::invalid("Give it a name, like Passport."));
    }
    let date = day(&input.date, "date")?.format(DAY).to_string();
    if input.every.is_some_and(|e| e.n == 0) {
        return Err(Error::invalid("It can't come round every 0 months."));
    }
    let place_id = clean(input.place_id);
    if let Some(id) = &place_id
        && index.get(id).is_none()
    {
        return Err(Error::NotFound("place"));
    }
    let item_id = clean(input.item_id);
    if let Some(id) = &item_id {
        let found: Option<i64> = store
            .conn
            .query_row("SELECT 1 FROM items WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        if found.is_none() {
            return Err(Error::NotFound("item"));
        }
    }
    Ok(Clean {
        name,
        input: RenewalInput {
            date,
            place_id,
            item_id,
            note: clean(input.note),
            ..input
        },
    })
}

impl Store {
    /// Every renewal, and the warranties kept on items that haven't ended
    /// more than a month ago, soonest first.
    pub fn renewals(&self, today: NaiveDate) -> Result<Vec<Renewal>> {
        let index = self.place_index()?;
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM renewals r LEFT JOIN items i ON i.id = r.item_id"
        ))?;
        let mut list = stmt
            .query_map([], |row| read(row, &index))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        // One that renews by itself has done so: it shows its next date.
        for r in list.iter_mut().filter(|r| r.verb == RenewalVerb::Renews) {
            if let (Some(every), Ok(mut date)) = (r.every, day(&r.date, "date")) {
                while date < today {
                    date = next_date(date, every);
                }
                r.date = date.format(DAY).to_string();
            }
        }
        let since = today
            .checked_sub_days(Days::new(WARRANTY_SHOWN_DAYS))
            .unwrap_or(today);
        let far = NaiveDate::from_ymd_opt(9999, 12, 31).unwrap_or(today);
        for item in self.warranties_ending(since, far)? {
            list.push(Renewal {
                id: format!("{FROM_ITEM}{}", item.id),
                name: format!("{} warranty", item.name),
                kind: RenewalKind::Warranties,
                date: item.warranty_until.unwrap_or_default(),
                verb: RenewalVerb::Ends,
                every: None,
                remind_days: 30,
                place_id: item.place_id,
                place_path: item.place_path,
                item_id: Some(item.id),
                item_name: Some(item.name),
                note: None,
                renewed_on: None,
                snoozed_until: None,
                from_item: true,
                files: Vec::new(),
            });
        }
        let mut files = self.renewal_files()?;
        for r in &mut list {
            r.files = files.remove(&r.id).unwrap_or_default();
        }
        list.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.name.cmp(&b.name)));
        Ok(list)
    }

    pub fn renewal(&self, id: &str, today: NaiveDate) -> Result<Renewal> {
        self.renewals(today)?
            .into_iter()
            .find(|r| r.id == id)
            .ok_or(Error::NotFound("renewal"))
    }

    pub fn create_renewal(&mut self, input: RenewalInput, today: NaiveDate) -> Result<Renewal> {
        let index = self.place_index()?;
        let Clean { name, input } = validate(input, self, &index)?;
        let id = new_id();
        let at = now();
        self.conn.execute(
            "INSERT INTO renewals (id, name, kind, date, verb, every_n, every_unit, remind_days,
                place_id, item_id, note, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
            params![
                id,
                name,
                kind_text(input.kind),
                input.date,
                verb_text(input.verb),
                input.every.map(|e| e.n),
                input.every.map(|e| unit_text(e.unit)),
                input.remind_days,
                input.place_id,
                input.item_id,
                input.note,
                at
            ],
        )?;
        self.renewal(&id, today)
    }

    pub fn update_renewal(
        &mut self,
        id: &str,
        input: RenewalInput,
        today: NaiveDate,
    ) -> Result<Renewal> {
        if id.starts_with(FROM_ITEM) {
            return Err(Error::invalid("A warranty is changed on its item's page."));
        }
        let index = self.place_index()?;
        let Clean { name, input } = validate(input, self, &index)?;
        let changed = self.conn.execute(
            "UPDATE renewals SET name = ?2, kind = ?3, date = ?4, verb = ?5, every_n = ?6,
                every_unit = ?7, remind_days = ?8, place_id = ?9, item_id = ?10, note = ?11,
                updated_at = ?12
             WHERE id = ?1",
            params![
                id,
                name,
                kind_text(input.kind),
                input.date,
                verb_text(input.verb),
                input.every.map(|e| e.n),
                input.every.map(|e| unit_text(e.unit)),
                input.remind_days,
                input.place_id,
                input.item_id,
                input.note,
                now()
            ],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("renewal"));
        }
        self.renewal(id, today)
    }

    pub fn delete_renewal(&mut self, id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let changed = tx.execute("DELETE FROM renewals WHERE id = ?1", [id])?;
        if changed == 0 {
            return Err(Error::NotFound("renewal"));
        }
        tx.execute("DELETE FROM reminders_shown WHERE renewal = ?1", [id])?;
        tx.commit()?;
        // Its files' rows went with it (ON DELETE CASCADE).
        self.remove_renewal_files(id)
    }

    /// Says it's dealt with: it moves on to `date`, or when that's left out,
    /// to the next time it comes round. A warranty moves to the new end
    /// date on its item.
    pub fn renew(&mut self, id: &str, date: Option<String>, today: NaiveDate) -> Result<Renewal> {
        let current = self.renewal(id, today)?;
        let next = match clean(date) {
            Some(date) => day(&date, "new date")?,
            None => match current.every {
                Some(every) => next_date(day(&current.date, "date")?, every),
                None => return Err(Error::invalid("Say when the new one ends.")),
            },
        };
        let next = next.format(DAY).to_string();
        if let Some(item) = id.strip_prefix(FROM_ITEM) {
            self.conn.execute(
                "UPDATE items SET warranty_until = ?2, updated_at = ?3 WHERE id = ?1",
                params![item, next, now()],
            )?;
        } else {
            self.conn.execute(
                "UPDATE renewals SET date = ?2, renewed_on = ?3, snoozed_until = NULL,
                    updated_at = ?4 WHERE id = ?1",
                params![id, next, today.format(DAY).to_string(), now()],
            )?;
        }
        self.renewal(id, today)
    }

    /// Puts its reminders off until `until`; the latest one comes again then.
    pub fn snooze_renewal(&mut self, id: &str, until: &str, today: NaiveDate) -> Result<Renewal> {
        if id.starts_with(FROM_ITEM) {
            return Err(Error::invalid("A warranty's reminders can't be put off."));
        }
        let until = day(until, "day")?.format(DAY).to_string();
        let tx = self.conn.transaction()?;
        let changed = tx.execute(
            "UPDATE renewals SET snoozed_until = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, until, now()],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("renewal"));
        }
        tx.execute("DELETE FROM reminders_shown WHERE renewal = ?1", [id])?;
        tx.commit()?;
        self.renewal(id, today)
    }
}

fn unit_text(unit: EveryUnit) -> &'static str {
    match unit {
        EveryUnit::Month => "month",
        EveryUnit::Year => "year",
    }
}
