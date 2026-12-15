//! A calendar file of every renewal (iCalendar, RFC 5545), for any calendar
//! app to open: each renewal is an all-day event on its date, repeating as it
//! comes round, with an alarm on each day MATHOM would remind, at the time
//! reminders come. It's a copy of how things stand when it's saved.

use chrono::{NaiveDate, NaiveDateTime, NaiveTime, Timelike};

use super::remind::leads;
use super::{EveryUnit, ReminderSettings, Renewal, RenewalVerb};
use crate::{Result, Store};

/// The longest a line may be, in bytes, before it's folded onto the next.
const LINE: usize = 75;

impl Store {
    /// The calendar file for every renewal still to come, and the ones gone
    /// by that still need dealing with. `stamp` is now, in UTC.
    pub fn renewals_calendar(&self, today: NaiveDate, stamp: NaiveDateTime) -> Result<String> {
        let settings = self.reminder_settings()?;
        let list: Vec<Renewal> = self
            .renewals(today)?
            .into_iter()
            // A warranty that's ended is only worth knowing in MATHOM.
            .filter(|r| !(r.from_item && ended(r, today)))
            .collect();
        Ok(calendar(&list, &settings, stamp))
    }
}

fn ended(r: &Renewal, today: NaiveDate) -> bool {
    NaiveDate::parse_from_str(&r.date, "%Y-%m-%d").is_ok_and(|date| date < today)
}

/// The calendar's text, with a line ending in CRLF as the format asks.
pub fn calendar(list: &[Renewal], settings: &ReminderSettings, stamp: NaiveDateTime) -> String {
    let at = NaiveTime::parse_from_str(&settings.at, "%H:%M").unwrap_or_default();
    let at = i64::from(at.hour() * 60 + at.minute());
    let mut lines = vec![
        "BEGIN:VCALENDAR".to_string(),
        "VERSION:2.0".into(),
        "PRODID:-//MATHOM//Renewals//EN".into(),
        "CALSCALE:GREGORIAN".into(),
        "METHOD:PUBLISH".into(),
        "NAME:MATHOM renewals".into(),
        "X-WR-CALNAME:MATHOM renewals".into(),
    ];
    for r in list {
        event(r, settings, at, stamp, &mut lines);
    }
    lines.push("END:VCALENDAR".into());
    let mut out = String::new();
    for line in &lines {
        fold(line, &mut out);
    }
    out
}

fn event(
    r: &Renewal,
    settings: &ReminderSettings,
    at: i64,
    stamp: NaiveDateTime,
    lines: &mut Vec<String>,
) {
    let Ok(date) = NaiveDate::parse_from_str(&r.date, "%Y-%m-%d") else {
        return;
    };
    let next = date.succ_opt().unwrap_or(date);
    let title = title(r);
    lines.push("BEGIN:VEVENT".into());
    // The same renewal keeps its id, so saving again changes it, not adds it.
    lines.push(format!("UID:{}@mathom", r.id));
    lines.push(format!("DTSTAMP:{}", stamp.format("%Y%m%dT%H%M%SZ")));
    lines.push(format!("DTSTART;VALUE=DATE:{}", date.format("%Y%m%d")));
    lines.push(format!("DTEND;VALUE=DATE:{}", next.format("%Y%m%d")));
    lines.push(format!("SUMMARY:{}", text(&title)));
    let about = description(r);
    if !about.is_empty() {
        lines.push(format!("DESCRIPTION:{}", text(&about)));
    }
    if let Some(every) = r.every {
        let freq = match every.unit {
            EveryUnit::Month => "MONTHLY",
            EveryUnit::Year => "YEARLY",
        };
        lines.push(format!("RRULE:FREQ={freq};INTERVAL={}", every.n.max(1)));
    }
    lines.push("TRANSP:TRANSPARENT".into());
    for lead in leads(r.remind_days, &settings.again) {
        lines.push("BEGIN:VALARM".into());
        lines.push("ACTION:DISPLAY".into());
        lines.push(format!("DESCRIPTION:{}", text(&title)));
        lines.push(format!("TRIGGER:{}", duration(at - lead * 24 * 60)));
        lines.push("END:VALARM".into());
    }
    lines.push("END:VEVENT".into());
}

/// "Passport ends", "Home insurance renews", "Boiler service is due".
fn title(r: &Renewal) -> String {
    let verb = match r.verb {
        RenewalVerb::Ends => "ends",
        RenewalVerb::Renews => "renews",
        RenewalVerb::Due => "is due",
    };
    format!("{} {verb}", r.name)
}

/// What to do, what it's for, where it's kept, and its note, a line each.
fn description(r: &Renewal) -> String {
    let what = match r.verb {
        _ if r.from_item => None,
        RenewalVerb::Ends => Some("Renew it before then.".to_string()),
        RenewalVerb::Renews => Some("It renews by itself: check it still suits you.".into()),
        RenewalVerb::Due => Some("Book it or do it.".into()),
    };
    let item = match (&r.item_name, r.from_item) {
        (Some(name), false) => Some(format!("For {name}.")),
        _ => None,
    };
    let kept = r.kept_in().map(|place| format!("Kept in {place}."));
    let note = r.note.as_deref().map(str::trim).filter(|n| !n.is_empty());
    [what, item, kept, note.map(String::from)]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n")
}

/// A length of time in minutes, as the format writes it: "-P89DT15H".
fn duration(minutes: i64) -> String {
    let sign = if minutes < 0 { "-" } else { "" };
    let n = minutes.unsigned_abs();
    let (days, hours, mins) = (n / 1440, n % 1440 / 60, n % 60);
    let mut out = format!("{sign}P");
    if days > 0 {
        out.push_str(&format!("{days}D"));
    }
    if hours > 0 || mins > 0 {
        out.push('T');
        if hours > 0 {
            out.push_str(&format!("{hours}H"));
        }
        if mins > 0 {
            out.push_str(&format!("{mins}M"));
        }
    }
    if days == 0 && hours == 0 && mins == 0 {
        out.push_str("T0S");
    }
    out
}

/// Text as the format keeps it: backslashes, commas, semicolons and line
/// breaks escaped.
fn text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            c => out.push(c),
        }
    }
    out
}

/// Adds `line` to `out`, folded so no line is longer than 75 bytes: each
/// fold starts with a space, and a character is never split.
fn fold(line: &str, out: &mut String) {
    let mut room = LINE;
    for c in line.chars() {
        if c.len_utf8() > room {
            out.push_str("\r\n ");
            room = LINE - 1;
        }
        out.push(c);
        room -= c.len_utf8();
    }
    out.push_str("\r\n");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_durations_as_the_format_does() {
        assert_eq!(duration(9 * 60 - 90 * 1440), "-P89DT15H");
        assert_eq!(duration(9 * 60 + 30), "PT9H30M");
        assert_eq!(duration(-30), "-PT30M");
        assert_eq!(duration(-1440), "-P1D");
        assert_eq!(duration(0), "PT0S");
    }

    #[test]
    fn escapes_text() {
        assert_eq!(
            text("Car; tax, MOT\\\nnote"),
            "Car\\; tax\\, MOT\\\\\\nnote"
        );
    }

    #[test]
    fn folds_long_lines_without_splitting_a_character() {
        let line = format!("DESCRIPTION:{}", "Office › Desk › Drawer ".repeat(6));
        let mut out = String::new();
        fold(&line, &mut out);
        let lines: Vec<&str> = out.trim_end_matches("\r\n").split("\r\n").collect();
        assert!(lines.len() > 1);
        assert!(lines.iter().all(|l| l.len() <= LINE));
        assert!(lines[1..].iter().all(|l| l.starts_with(' ')));
        let unfolded: String = lines
            .iter()
            .enumerate()
            .map(|(i, l)| if i == 0 { *l } else { &l[1..] })
            .collect();
        assert_eq!(unfolded, line);
    }
}
