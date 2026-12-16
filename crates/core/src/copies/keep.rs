//! Which copies are kept: every one from the last 24 hours, then the newest
//! of each of the last 7 days, of each of the last 5 weeks and of each of the
//! last 12 months, and always the newest. The rest are let go after each
//! backup.

use chrono::{DateTime, Datelike, Duration, Utc};
use serde::Serialize;
use ts_rs::TS;

/// Why a copy is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(rename = "CopyKept")]
pub enum Kept {
    Latest,
    /// Made in the last 24 hours.
    Recent,
    Day,
    Week,
    Month,
}

const HOURS: i64 = 24;
const DAYS: i64 = 7;
const WEEKS: i64 = 5;
const MONTHS: i32 = 12;

/// For each copy, in the same order, why it's kept, or `None` to let it go.
pub fn keep(made: &[DateTime<Utc>], now: DateTime<Utc>) -> Vec<Option<Kept>> {
    let mut kept: Vec<Option<Kept>> = vec![None; made.len()];
    let newest_where = |test: &dyn Fn(&DateTime<Utc>) -> bool| {
        made.iter()
            .enumerate()
            .filter(|(_, at)| test(at))
            .max_by_key(|(_, at)| **at)
            .map(|(i, _)| i)
    };
    if let Some(i) = newest_where(&|_| true) {
        kept[i] = Some(Kept::Latest);
    }
    for (i, at) in made.iter().enumerate() {
        if now - *at < Duration::hours(HOURS) {
            kept[i].get_or_insert(Kept::Recent);
        }
    }
    let today = now.date_naive();
    for d in 0..DAYS {
        let day = today - Duration::days(d);
        if let Some(i) = newest_where(&|at| at.date_naive() == day) {
            kept[i].get_or_insert(Kept::Day);
        }
    }
    for w in 0..WEEKS {
        let week = (today - Duration::weeks(w)).iso_week();
        if let Some(i) = newest_where(&|at| at.date_naive().iso_week() == week) {
            kept[i].get_or_insert(Kept::Week);
        }
    }
    let month = today.year() * 12 + today.month0() as i32;
    for m in 0..MONTHS {
        let wanted = month - m;
        if let Some(i) = newest_where(&|at| at.year() * 12 + at.month0() as i32 == wanted) {
            kept[i].get_or_insert(Kept::Month);
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn keeps_a_day_then_a_day_a_week_and_a_month() {
        let now = at("2026-12-16T16:00:00Z");
        // Every 6 hours for 400 days.
        let made: Vec<DateTime<Utc>> = (0..400 * 4).map(|n| now - Duration::hours(6 * n)).collect();
        let kept = keep(&made, now);
        let count = |k: Kept| kept.iter().filter(|x| **x == Some(k)).count();
        assert_eq!(kept[0], Some(Kept::Latest));
        // The last 24 hours are all kept: 18, 12 and 6 hours ago.
        assert_eq!(
            kept[1..5],
            [
                Some(Kept::Recent),
                Some(Kept::Recent),
                Some(Kept::Recent),
                None
            ]
        );
        // Today's and yesterday's newest are kept already, so 5 more days.
        assert_eq!(count(Kept::Day), 5);
        assert!(count(Kept::Week) >= 3 && count(Kept::Week) <= 5);
        assert!(count(Kept::Month) >= 10 && count(Kept::Month) <= 12);
        // Nothing older than a year.
        for (i, k) in kept.iter().enumerate() {
            if k.is_some() {
                assert!(now - made[i] < Duration::days(370));
            }
        }
    }

    #[test]
    fn always_keeps_the_newest_however_old() {
        let now = at("2026-12-16T16:00:00Z");
        let made = vec![at("2024-01-01T00:00:00Z"), at("2023-01-01T00:00:00Z")];
        assert_eq!(keep(&made, now), vec![Some(Kept::Latest), None]);
        assert!(keep(&[], now).is_empty());
    }
}
