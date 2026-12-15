//! When reminders come: each renewal reminds first `remind_days` before its
//! date, then again on the days `again` names, and once more the day after
//! if it's gone by. Each comes once, and one missed while MATHOM was closed
//! comes the next time it looks, as the latest one only.

use chrono::NaiveDate;
use rusqlite::{OptionalExtension, params};

use super::rows::day;
use super::{ReminderSettings, Renewal, RenewalVerb};
use crate::store::now;
use crate::{Error, Result, Store};

/// A reminder that's due: the renewal, and how many days before its date
/// this one is (-1 once it's gone by).
#[derive(Debug, Clone)]
pub struct DueReminder {
    pub renewal: Renewal,
    pub lead: i64,
    /// Days from today to the date: negative once it's gone by.
    pub days: i64,
}

/// The days before the date a renewal reminds on, latest first.
pub(crate) fn leads(remind_days: u32, again: &[u32]) -> Vec<i64> {
    let mut out: Vec<i64> = again
        .iter()
        .filter(|&&d| d < remind_days)
        .map(|&d| i64::from(d))
        .collect();
    out.push(i64::from(remind_days));
    out.sort_unstable();
    out.dedup();
    out
}

/// The reminder `r` is on today, if any: the latest of its days that has come.
pub(crate) fn reminder_on(r: &Renewal, again: &[u32], today: NaiveDate) -> Option<(i64, i64)> {
    let date = NaiveDate::parse_from_str(&r.date, "%Y-%m-%d").ok()?;
    if let Some(until) = r
        .snoozed_until
        .as_deref()
        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
        && until > today
    {
        return None;
    }
    let days = (date - today).num_days();
    if days < 0 {
        // A warranty that's ended is only worth knowing, not chasing.
        return (!r.from_item && r.verb != RenewalVerb::Renews).then_some((-1, days));
    }
    leads(r.remind_days, again)
        .into_iter()
        .find(|&lead| lead >= days)
        .map(|lead| (lead, days))
}

impl Store {
    pub fn reminder_settings(&self) -> Result<ReminderSettings> {
        let value: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'reminders'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(value
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default())
    }

    pub fn set_reminder_settings(
        &mut self,
        mut settings: ReminderSettings,
    ) -> Result<ReminderSettings> {
        let at = chrono::NaiveTime::parse_from_str(settings.at.trim(), "%H:%M")
            .map_err(|_| Error::invalid("The time should look like 09:00."))?;
        settings.at = at.format("%H:%M").to_string();
        settings.again.sort_unstable_by(|a, b| b.cmp(a));
        settings.again.dedup();
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('reminders', ?1)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [serde_json::to_string(&settings)?],
        )?;
        Ok(settings)
    }

    /// The reminders due today that haven't been shown yet, soonest first.
    pub fn due_reminders(&self, today: NaiveDate) -> Result<Vec<DueReminder>> {
        let again = self.reminder_settings()?.again;
        let mut out = Vec::new();
        for renewal in self.renewals(today)? {
            let Some((lead, days)) = reminder_on(&renewal, &again, today) else {
                continue;
            };
            let shown: Option<i64> = self
                .conn
                .query_row(
                    "SELECT 1 FROM reminders_shown WHERE renewal = ?1 AND for_date = ?2 AND lead = ?3",
                    params![renewal.id, renewal.date, lead],
                    |r| r.get(0),
                )
                .optional()?;
            if shown.is_none() {
                out.push(DueReminder {
                    renewal,
                    lead,
                    days,
                });
            }
        }
        out.sort_by_key(|d| d.days);
        Ok(out)
    }

    /// Notes that a reminder was shown, so it doesn't come again.
    pub fn reminder_shown(&mut self, id: &str, for_date: &str, lead: i64) -> Result<()> {
        day(for_date, "date")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO reminders_shown (renewal, for_date, lead, shown_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![id, for_date, lead, now()],
        )?;
        Ok(())
    }
}
