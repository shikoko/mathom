//! What AI apps send to change the library, as the tools in `changes`
//! describe it to them.

use schemars::JsonSchema;
use serde::Deserialize;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AddItemArgs {
    /// What it is, as the user calls it, like "Cordless drill".
    pub name: String,
    /// Where it's kept: a place's id from `list_places` or `search`. Leave it
    /// out if the user didn't say; don't guess.
    #[serde(default)]
    pub place_id: Option<String>,
    /// What it cost, like "129.99".
    #[serde(default)]
    pub price: Option<String>,
    /// The price's currency, like "USD", when it isn't the library's own.
    #[serde(default)]
    pub currency: Option<String>,
    /// When it was bought, YYYY-MM-DD.
    #[serde(default)]
    pub bought_on: Option<String>,
    /// The shop it came from.
    #[serde(default)]
    pub bought_from: Option<String>,
    #[serde(default)]
    pub serial: Option<String>,
    /// The last day of its warranty, YYYY-MM-DD.
    #[serde(default)]
    pub warranty_until: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub notes: Option<String>,
    /// Why, in a few words the user sees beside the change in MATHOM, like
    /// "You bought it today" or "You said you moved it".
    pub why: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MoveItemArgs {
    /// The item's id, from `search` or `list_items`.
    pub id: String,
    /// Where it's kept now: a place's id from `list_places` or `search`.
    pub place_id: String,
    /// Why, in a few words the user sees beside the change in MATHOM, like
    /// "You bought it today" or "You said you moved it".
    pub why: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EditItemArgs {
    /// The item's id, from `search` or `list_items`.
    pub id: String,
    /// Only what changes: anything left out stays as it is, and "" clears it.
    #[serde(default)]
    pub name: Option<String>,
    /// What it cost, like "129.99".
    #[serde(default)]
    pub price: Option<String>,
    /// When it was bought, YYYY-MM-DD.
    #[serde(default)]
    pub bought_on: Option<String>,
    /// The shop it came from.
    #[serde(default)]
    pub bought_from: Option<String>,
    #[serde(default)]
    pub serial: Option<String>,
    /// The last day of its warranty, YYYY-MM-DD.
    #[serde(default)]
    pub warranty_until: Option<String>,
    /// All its tags from now on, replacing the ones it has.
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    /// Its notes from now on, replacing what's there.
    #[serde(default)]
    pub notes: Option<String>,
    /// Why, in a few words the user sees beside the change in MATHOM, like
    /// "You bought it today" or "You said you moved it".
    pub why: String,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Documents,
    Insurance,
    Subscriptions,
    Car,
    /// Looking after the home, like a boiler service.
    Home,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Verb {
    /// It stops being valid unless renewed, like a passport.
    Ends,
    /// It renews by itself unless stopped, like a policy or a subscription.
    Renews,
    /// Something needs doing, like a service or an inspection.
    Due,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Unit {
    Month,
    Year,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AddRenewalArgs {
    /// What it is, like "Passport" or "Car insurance".
    pub name: String,
    pub kind: Kind,
    /// The next date it ends, renews or is due, YYYY-MM-DD.
    pub date: String,
    pub verb: Verb,
    /// How often it comes round, with `every_unit`: 1 and "year" for yearly.
    /// Leave both out for once.
    #[serde(default)]
    pub every_n: Option<u32>,
    #[serde(default)]
    pub every_unit: Option<Unit>,
    /// How many days before the date to start reminding. 30 unless set.
    #[serde(default)]
    pub remind_days: Option<u32>,
    /// The thing it's for, like the car for its insurance: an item's id.
    #[serde(default)]
    pub item_id: Option<String>,
    /// Where its paper or card is kept: a place's id.
    #[serde(default)]
    pub place_id: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    /// Why, in a few words the user sees beside the change in MATHOM, like
    /// "You bought it today" or "You said you moved it".
    pub why: String,
}

/// A price as the AI app wrote it, like "129.99" or "129,99", in cents.
pub fn price(text: Option<&str>) -> Result<Option<i64>, String> {
    let Some(text) = text.map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    let wrong = || format!("\"{text}\" isn't a price. Write it like 129.99.");
    let plain = text.replace(',', ".");
    let (whole, part) = plain.split_once('.').unwrap_or((&plain, ""));
    if whole.is_empty()
        || part.len() > 2
        || !(whole.chars().chain(part.chars())).all(|c| c.is_ascii_digit())
    {
        return Err(wrong());
    }
    let whole: i64 = whole.parse().map_err(|_| wrong())?;
    let part: i64 = if part.is_empty() {
        0
    } else {
        format!("{part:0<2}").parse().map_err(|_| wrong())?
    };
    Ok(Some(whole * 100 + part))
}
