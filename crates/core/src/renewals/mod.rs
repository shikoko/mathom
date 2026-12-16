//! Renewals and reminders: passports and ID cards that end, policies and
//! subscriptions that renew by themselves, services that fall due, and the
//! warranties kept on items. Each has a date, how often it comes round, how
//! early it starts reminding, and where its paper is kept.

mod calendar;
mod files;
mod remind;
mod rows;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::types::{Crumb, PlaceKind};

pub use remind::DueReminder;
pub(crate) use rows::day;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum RenewalKind {
    Documents,
    Insurance,
    Subscriptions,
    Car,
    /// Looking after the home: a boiler service, smoke alarm batteries.
    Home,
    Warranties,
}

/// What happens on the date.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum RenewalVerb {
    /// It stops being valid unless renewed: a passport, a warranty.
    Ends,
    /// It renews by itself unless stopped: a policy, a subscription.
    Renews,
    /// Something needs doing: a service, an inspection.
    Due,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum EveryUnit {
    Month,
    Year,
}

/// How often it comes round: every `n` months or years.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Every {
    pub n: u32,
    pub unit: EveryUnit,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Renewal {
    /// Its id, or `item:<id>` for a warranty kept on an item.
    pub id: String,
    pub name: String,
    pub kind: RenewalKind,
    /// The next date, 'YYYY-MM-DD'.
    pub date: String,
    pub verb: RenewalVerb,
    /// Null when it comes once.
    pub every: Option<Every>,
    /// How many days before the date it starts reminding.
    pub remind_days: u32,
    /// Where its paper, card or thing is kept.
    pub place_id: Option<String>,
    /// From the home down to where it's kept.
    pub place_path: Vec<Crumb>,
    pub item_id: Option<String>,
    pub item_name: Option<String>,
    pub note: Option<String>,
    /// The day it was last said to be dealt with.
    pub renewed_on: Option<String>,
    /// Reminders are put off until this day.
    pub snoozed_until: Option<String>,
    /// A warranty kept on its item, so it's changed on the item.
    pub from_item: bool,
    /// Files kept with it, like the policy, oldest first. A warranty's are
    /// its item's.
    pub files: Vec<RenewalFile>,
}

/// A file kept with a renewal, like the policy or a scan of the passport.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenewalFile {
    pub id: String,
    /// What it is, like "Receipt", when its name says.
    pub label: Option<String>,
    pub file_name: String,
    /// Absolute path on this computer.
    pub path: String,
    pub mime: Option<String>,
    pub size: i64,
    /// One of the files on a warranty's item: it's removed on the item's page.
    pub on_item: bool,
}

impl Renewal {
    /// Where it's kept, without the home: "Office › Desk". A level only
    /// shows when it's kept on the level itself.
    pub fn kept_in(&self) -> Option<String> {
        let last = self.place_path.len().saturating_sub(1);
        let names: Vec<&str> = self
            .place_path
            .iter()
            .enumerate()
            .filter(|(i, c)| {
                c.kind != PlaceKind::Home && (c.kind != PlaceKind::Level || *i == last)
            })
            .map(|(_, c)| c.name.as_str())
            .collect();
        (!names.is_empty()).then(|| names.join(" › "))
    }
}

/// A renewal as the add and edit form sends it.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenewalInput {
    pub name: String,
    pub kind: RenewalKind,
    pub date: String,
    pub verb: RenewalVerb,
    pub every: Option<Every>,
    pub remind_days: u32,
    pub place_id: Option<String>,
    pub item_id: Option<String>,
    pub note: Option<String>,
}

/// How reminders come, for every renewal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ReminderSettings {
    /// Whether the system shows a notification when a reminder comes.
    pub notify: bool,
    /// The time of day reminders come, 'HH:MM'.
    pub at: String,
    /// After a renewal's first reminder, how many days before the date to
    /// remind again: 0 is the day itself.
    pub again: Vec<u32>,
    /// Whether closing the window leaves MATHOM running in the tray or the
    /// menu bar, so reminders still come.
    #[serde(default)]
    pub keep_running: bool,
}

impl Default for ReminderSettings {
    fn default() -> Self {
        ReminderSettings {
            notify: true,
            at: "09:00".into(),
            again: vec![7, 0],
            keep_running: false,
        }
    }
}

/// The prefix that marks a warranty kept on an item.
pub(crate) const FROM_ITEM: &str = "item:";

/// How long after it ends a warranty still shows.
pub(crate) const WARRANTY_SHOWN_DAYS: u64 = 30;
