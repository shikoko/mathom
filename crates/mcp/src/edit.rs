//! Turning a partial edit from an AI app into a whole item, as MATHOM's own
//! form would save it: what the app left out stays, and "" clears.

use mathom_core::{Item, ItemInput};

use crate::args::{EditItemArgs, price};

/// An item as the form would send it back.
pub fn input_of(item: &Item) -> ItemInput {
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

/// `edit` on top of `input`.
pub fn apply(mut input: ItemInput, edit: EditItemArgs) -> mathom_core::Result<ItemInput> {
    let set = |field: &mut Option<String>, value: Option<String>| {
        if let Some(value) = value {
            *field = Some(value).filter(|v| !v.trim().is_empty());
        }
    };
    if let Some(name) = edit.name.filter(|n| !n.trim().is_empty()) {
        input.name = name;
    }
    if let Some(text) = edit.price {
        input.price_cents = price(Some(&text)).map_err(mathom_core::Error::Invalid)?;
    }
    set(&mut input.purchased_on, edit.bought_on);
    set(&mut input.purchased_from, edit.bought_from);
    set(&mut input.serial, edit.serial);
    set(&mut input.warranty_until, edit.warranty_until);
    set(&mut input.notes, edit.notes);
    if let Some(tags) = edit.tags {
        input.tags = tags;
    }
    Ok(input)
}
