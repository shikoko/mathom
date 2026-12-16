//! What a change did, field by field, in words for the app to show: an
//! added thing's details, an edit's before and after, a renewal's dates.

use crate::{Crumb, EveryUnit, Item, PlaceKind, Renewal, RenewalVerb};

use super::FieldChange;

/// A place's path without the home, and without levels unless the place is
/// one: "Garage › Shelf unit".
pub(crate) fn path_text(path: &[Crumb]) -> Option<String> {
    let last = path.len().saturating_sub(1);
    let names: Vec<&str> = path
        .iter()
        .enumerate()
        .filter(|(i, c)| c.kind != PlaceKind::Home && (c.kind != PlaceKind::Level || *i == last))
        .map(|(_, c)| c.name.as_str())
        .collect();
    (!names.is_empty()).then(|| names.join(" › "))
}

pub(crate) fn money(cents: i64, currency: &str) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let cents = cents.unsigned_abs();
    format!("{sign}{}.{:02} {currency}", cents / 100, cents % 100)
}

/// An item's fields as labelled words, in the order the item page shows them.
fn item_words(item: &Item, currency: &str) -> Vec<(String, Option<String>)> {
    let s = &item.summary;
    let mut words = vec![
        ("Place".to_string(), path_text(&s.place_path)),
        (
            "Price".to_string(),
            s.price_cents
                .map(|c| money(c, s.currency.as_deref().unwrap_or(currency))),
        ),
        ("Bought".to_string(), s.purchased_on.clone()),
        ("From".to_string(), item.purchased_from.clone()),
        ("Serial".to_string(), item.serial.clone()),
        ("Warranty until".to_string(), s.warranty_until.clone()),
        (
            "Tags".to_string(),
            (!s.tags.is_empty()).then(|| s.tags.join(", ")),
        ),
        ("Notes".to_string(), item.notes.clone()),
    ];
    for field in &item.fields {
        words.push((field.label.clone(), Some(field.value.clone())));
    }
    words
}

/// Everything a new thing was given.
pub(crate) fn added(item: &Item, currency: &str) -> Vec<FieldChange> {
    item_words(item, currency)
        .into_iter()
        .filter_map(|(label, after)| {
            after.map(|after| FieldChange {
                label,
                before: None,
                after: Some(after),
            })
        })
        .collect()
}

/// What's different between an item before and after: its name first, then
/// each field that changed, those that went or came included.
pub(crate) fn changed(before: &Item, after: &Item, currency: &str) -> Vec<FieldChange> {
    let mut out = Vec::new();
    if before.summary.name != after.summary.name {
        out.push(FieldChange {
            label: "Name".to_string(),
            before: Some(before.summary.name.clone()),
            after: Some(after.summary.name.clone()),
        });
    }
    let was = item_words(before, currency);
    let now = item_words(after, currency);
    for (label, after) in &now {
        let before = was
            .iter()
            .find(|(l, _)| l == label)
            .and_then(|(_, v)| v.clone());
        if before != *after {
            out.push(FieldChange {
                label: label.clone(),
                before,
                after: after.clone(),
            });
        }
    }
    for (label, before) in was {
        if before.is_some() && !now.iter().any(|(l, _)| *l == label) {
            out.push(FieldChange {
                label,
                before,
                after: None,
            });
        }
    }
    out
}

/// A new renewal's date, how often it comes round and where it's kept.
pub(crate) fn renewal(r: &Renewal) -> Vec<FieldChange> {
    let verb = match r.verb {
        RenewalVerb::Ends => "Ends",
        RenewalVerb::Renews => "Renews",
        RenewalVerb::Due => "Due",
    };
    let every = r.every.map(|e| match (e.n, e.unit) {
        (1, EveryUnit::Month) => "Every month".to_string(),
        (1, EveryUnit::Year) => "Every year".to_string(),
        (n, EveryUnit::Month) => format!("Every {n} months"),
        (n, EveryUnit::Year) => format!("Every {n} years"),
    });
    let remind = Some(match r.remind_days {
        0 => "On the day".to_string(),
        1 => "1 day before".to_string(),
        n => format!("{n} days before"),
    });
    [
        (verb, Some(r.date.clone())),
        ("Comes round", every),
        ("Reminds", remind),
        ("For", r.item_name.clone()),
        ("Kept in", r.kept_in()),
        ("Note", r.note.clone()),
    ]
    .into_iter()
    .filter_map(|(label, after)| {
        after.map(|after| FieldChange {
            label: label.to_string(),
            before: None,
            after: Some(after),
        })
    })
    .collect()
}

/// Whether an edit only moved the thing.
pub(crate) fn only_moved(fields: &[FieldChange]) -> bool {
    !fields.is_empty() && fields.iter().all(|f| f.label == "Place")
}
