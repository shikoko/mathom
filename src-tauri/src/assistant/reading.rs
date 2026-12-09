//! Asking the assistant what's on a photo: what MATHOM tells it, the shape of
//! the answer it asks for, and reading that answer back into suggestions.
//! The same words and shape go to every provider, so they all suggest alike.

use mathom_core::{Detail, Found, NewSuggestion, PhotoBox, PlacePath, ScanKind};
use serde::Deserialize;
use serde_json::{Value, json};

/// The longest side of the photo the assistant is sent. Claude reads up to
/// this without shrinking it again; the others read it as sharply.
pub const EDGE: u32 = 1568;

/// The most suggestions kept from one photo.
const MOST: usize = 60;

/// How a provider writes where a thing is on the photo. Gemini was trained
/// on `[ymin, xmin, ymax, xmax]`, so it's asked for that; the rest for
/// `[x_min, y_min, x_max, y_max]`. Both run from 0 to 1000.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum BoxOrder {
    XFirst,
    YFirst,
}

/// One question about one photo.
pub struct Ask {
    pub system: String,
    pub prompt: String,
    pub schema: Value,
    order: BoxOrder,
    width: u32,
    height: u32,
    /// The places by their short ids: `p1` is the first.
    places: Vec<String>,
}

const SYSTEM: &str = "\
You help someone keep a record of the things they own at home, for insurance, \
warranties and finding things again. You look at one photo and list the separate \
things in it worth recording. Nothing is saved until the owner has checked it.

The photo is either of the things themselves, or of a receipt, invoice or order \
for things bought.

- kind: receipt when the photo is mostly a receipt, invoice or order, otherwise \
things.
- shop: on a receipt, the shop or seller's name as printed. Empty otherwise.
- date: on a receipt, the day it was bought as YYYY-MM-DD. Empty when there's \
none or it isn't a receipt.
- title: what the photo shows in a few words, like \"Desk drawer\", \"Kitchen \
shelf\" or \"Receipt from Currys\".

On a receipt, each item is one line bought: its box goes round that line, its \
price is the price of one as printed (price_seen true), and its details are what \
the line says, like Brand and Model, with seen true. Leave out bags, deposits, \
discounts, delivery, tax and totals. leave_out is true for food, drink, \
toiletries and other things used up.

- One entry per thing. Leave out the room itself and what's built into it (walls, \
shelves, the table things lie on), people, pets, plants and food.
- name: what it is in a few plain words, without the brand, starting with a \
capital letter, like \"Over-ear headphones\" or \"Cordless drill\".
- box: where it is on the photo, tightly around it.
- details: only what helps tell it apart later, like Brand, Model, Serial number, \
Colour, Material or Size. seen is true only when you can read or plainly see it \
on the photo (a logo, a label, printed text), false when it's your guess from \
its shape or style. Never make up serial numbers.
- price: about what it costs new, as a plain number in the currency given. 0 when \
you can't say. price_seen is true only when a price is printed on the photo, like \
on a tag or a receipt.
- tag: the kind of thing in a word or two, like Electronics, Tools, Clothing, \
Kitchen, Books or Jewellery. Empty when nothing fits.
- place: the id of the place it most likely belongs in, from the list given. \
Things on one photo usually share the place it was taken in; otherwise pick where \
things like it are kept. Empty when nothing fits.
- place_why: why that place, in a few words, like \"Where the photo was taken\" \
or \"Where tools are kept\".
- sure: how sure you are of what the thing is: sure, fairly or unsure.
- ask: when you're unsure what it is, or think it isn't worth recording, one \
short question for the owner, like \"A lighter or a USB stick?\". Otherwise empty.
- leave_out: true for small, cheap or throwaway things most people don't keep a \
record of, like pens, loose cables, packaging and paper.";

impl Ask {
    pub fn new(places: &[PlacePath], currency: &str, order: BoxOrder, size: (u32, u32)) -> Ask {
        let (width, height) = size;
        let mut prompt =
            format!("The photo is {width} × {height} pixels. Prices are in {currency}.\n\n");
        if places.is_empty() {
            prompt.push_str("This home has no rooms yet, so leave place empty.\n");
        } else {
            prompt.push_str("Places in this home, as id: where it is\n");
            for (i, place) in places.iter().enumerate() {
                prompt.push_str(&format!("p{}: {}\n", i + 1, place.path));
            }
        }
        prompt.push_str("\nList the things on this photo.");
        Ask {
            system: SYSTEM.to_string(),
            prompt,
            schema: schema(order),
            order,
            width,
            height,
            places: places.iter().map(|p| p.id.clone()).collect(),
        }
    }

    /// Reads the assistant's answer: what the photo shows, and the things on
    /// it. Which model answered and how long it took are left for the caller.
    pub fn read(&self, text: &str) -> Result<Found, String> {
        let json = between_braces(text)
            .ok_or("The assistant's answer wasn't the list MATHOM asked for. Try again.")?;
        let reply: Reply = serde_json::from_str(json)
            .map_err(|_| "The assistant's answer wasn't the list MATHOM asked for. Try again.")?;
        let things = reply
            .items
            .into_iter()
            .filter(|t| !t.name.trim().is_empty())
            .take(MOST)
            .map(|t| self.suggestion(t))
            .collect();
        let filled = |text: String| Some(text.trim().to_string()).filter(|t| !t.is_empty());
        let kind = ScanKind::parse(reply.kind.trim());
        let receipt = kind == ScanKind::Receipt;
        Ok(Found {
            title: filled(reply.title),
            kind,
            shop: filled(reply.shop).filter(|_| receipt),
            bought_on: filled(reply.date).filter(|_| receipt),
            things,
            ..Found::default()
        })
    }

    fn suggestion(&self, thing: Thing) -> NewSuggestion {
        let price = thing.price.filter(|p| p.is_finite() && *p > 0.0);
        NewSuggestion {
            name: thing.name.trim().to_string(),
            photo_box: self.photo_box(&thing.r#box),
            details: thing
                .details
                .into_iter()
                .map(|d| Detail {
                    label: d.label,
                    value: d.value,
                    seen: d.seen,
                })
                .collect(),
            price_cents: price.map(|p| (p * 100.0).round().min(1e12) as i64),
            price_seen: price.is_some() && thing.price_seen,
            tag: Some(thing.tag),
            place_id: self.place(&thing.place),
            place_why: Some(thing.place_why),
            sure: match thing.sure.trim().to_lowercase().as_str() {
                "sure" => 3,
                "fairly" => 2,
                _ => 1,
            },
            ask: Some(thing.ask),
            leave_out: thing.leave_out,
        }
    }

    /// The place a short id names. A model that sent the long id back is
    /// understood too.
    fn place(&self, id: &str) -> Option<String> {
        let id = id.trim();
        let short = id
            .strip_prefix(['p', 'P'])
            .and_then(|n| n.parse::<usize>().ok())
            .and_then(|n| n.checked_sub(1))
            .and_then(|n| self.places.get(n));
        short
            .or_else(|| self.places.iter().find(|p| p.as_str() == id))
            .cloned()
    }

    /// A box as fractions of the photo. Some models answer in pixels of the
    /// photo they were sent instead of 0 to 1000, so a box past 1000 is read
    /// as pixels.
    fn photo_box(&self, raw: &[f64]) -> Option<PhotoBox> {
        let [a, b, c, d] = <[f64; 4]>::try_from(raw).ok()?;
        if ![a, b, c, d].iter().all(|v| v.is_finite()) {
            return None;
        }
        let (x0, y0, x1, y1) = match self.order {
            BoxOrder::XFirst => (a, b, c, d),
            BoxOrder::YFirst => (b, a, d, c),
        };
        let pixels = x0.max(x1) > 1000.5 || y0.max(y1) > 1000.5;
        let (sx, sy) = if pixels {
            (self.width as f64, self.height as f64)
        } else {
            (1000.0, 1000.0)
        };
        let fit = |v: f64, s: f64| (v / s).clamp(0.0, 1.0);
        let (left, right) = (fit(x0.min(x1), sx), fit(x0.max(x1), sx));
        let (top, bottom) = (fit(y0.min(y1), sy), fit(y0.max(y1), sy));
        let (w, h) = (right - left, bottom - top);
        (w > 0.005 && h > 0.005).then_some(PhotoBox {
            x: left,
            y: top,
            w,
            h,
        })
    }
}

/// The answer's shape. Every field is required and nothing else is allowed,
/// which is what OpenAI's strict mode needs and what the others accept.
fn schema(order: BoxOrder) -> Value {
    let box_note = match order {
        BoxOrder::XFirst => {
            "[x_min, y_min, x_max, y_max], each from 0 to 1000 across the photo's width and height"
        }
        BoxOrder::YFirst => "[ymin, xmin, ymax, xmax], each from 0 to 1000",
    };
    json!({
        "type": "object",
        "properties": {
            "kind": { "type": "string", "enum": ["things", "receipt"] },
            "shop": { "type": "string" },
            "date": { "type": "string", "description": "YYYY-MM-DD, or empty" },
            "title": { "type": "string" },
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "box": { "type": "array", "items": { "type": "integer" }, "description": box_note },
                        "details": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "label": { "type": "string" },
                                    "value": { "type": "string" },
                                    "seen": { "type": "boolean" }
                                },
                                "required": ["label", "value", "seen"],
                                "additionalProperties": false
                            }
                        },
                        "price": { "type": "number" },
                        "price_seen": { "type": "boolean" },
                        "tag": { "type": "string" },
                        "place": { "type": "string" },
                        "place_why": { "type": "string" },
                        "sure": { "type": "string", "enum": ["sure", "fairly", "unsure"] },
                        "ask": { "type": "string" },
                        "leave_out": { "type": "boolean" }
                    },
                    "required": [
                        "name", "box", "details", "price", "price_seen", "tag", "place",
                        "place_why", "sure", "ask", "leave_out"
                    ],
                    "additionalProperties": false
                }
            }
        },
        "required": ["kind", "shop", "date", "title", "items"],
        "additionalProperties": false
    })
}

/// The JSON in an answer, without any words or code fences around it.
fn between_braces(text: &str) -> Option<&str> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    (end > start).then(|| &text[start..=end])
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Reply {
    kind: String,
    shop: String,
    date: String,
    title: String,
    items: Vec<Thing>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Thing {
    name: String,
    r#box: Vec<f64>,
    details: Vec<ThingDetail>,
    price: Option<f64>,
    price_seen: bool,
    tag: String,
    place: String,
    place_why: String,
    sure: String,
    ask: String,
    leave_out: bool,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ThingDetail {
    label: String,
    value: String,
    seen: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use mathom_core::PlaceKind;

    fn places() -> Vec<PlacePath> {
        vec![
            PlacePath {
                id: "room-id".into(),
                kind: PlaceKind::Room,
                path: "Office".into(),
            },
            PlacePath {
                id: "desk-id".into(),
                kind: PlaceKind::Furniture,
                path: "Office › Desk".into(),
            },
        ]
    }

    #[test]
    fn tells_the_assistant_the_places_by_short_ids() {
        let ask = Ask::new(&places(), "EUR", BoxOrder::XFirst, (1568, 1032));
        assert!(
            ask.prompt
                .contains("1568 × 1032 pixels. Prices are in EUR.")
        );
        assert!(ask.prompt.contains("p1: Office\np2: Office › Desk\n"));
        assert!(!ask.prompt.contains("desk-id"));
        let empty = Ask::new(&[], "GBP", BoxOrder::XFirst, (10, 10));
        assert!(empty.prompt.contains("no rooms yet"));
    }

    #[test]
    fn the_schema_requires_every_field() {
        let schema = schema(BoxOrder::YFirst);
        let top = schema["properties"].as_object().unwrap();
        assert_eq!(top.len(), schema["required"].as_array().unwrap().len());
        let item = &schema["properties"]["items"]["items"];
        let properties = item["properties"].as_object().unwrap();
        let required: Vec<_> = item["required"].as_array().unwrap().iter().collect();
        assert_eq!(properties.len(), required.len());
        assert_eq!(item["additionalProperties"], false);
        assert!(
            item["properties"]["box"]["description"]
                .as_str()
                .unwrap()
                .starts_with("[ymin")
        );
    }

    #[test]
    fn reads_an_answer_into_suggestions() {
        let ask = Ask::new(&places(), "EUR", BoxOrder::XFirst, (1568, 1032));
        let text = r#"```json
        {"title": "Desk flat lay", "items": [
          {"name": "Over-ear headphones", "box": [678, 383, 906, 923],
           "details": [{"label": "Brand", "value": "Marshall", "seen": false}],
           "price": 99.5, "price_seen": false, "tag": "Electronics", "place": "p2",
           "place_why": "Where electronics are kept", "sure": "fairly", "ask": "", "leave_out": false},
          {"name": "  ", "box": [], "details": [], "price": 0, "price_seen": false, "tag": "",
           "place": "", "place_why": "", "sure": "sure", "ask": "", "leave_out": false},
          {"name": "Red case", "box": [416, 414, 542, 466], "details": [], "price": 0,
           "price_seen": true, "tag": "", "place": "room-id", "place_why": "", "sure": "unsure",
           "ask": "A lighter or a USB stick?", "leave_out": false}
        ]}
        ```"#;
        let found = ask.read(text).unwrap();
        assert_eq!(found.title.as_deref(), Some("Desk flat lay"));
        assert_eq!(found.kind, ScanKind::Things, "no kind given");
        let things = found.things;
        assert_eq!(things.len(), 2);
        let headphones = &things[0];
        assert_eq!(headphones.place_id.as_deref(), Some("desk-id"));
        assert_eq!(headphones.price_cents, Some(9950));
        assert_eq!(headphones.sure, 2);
        let b = headphones.photo_box.unwrap();
        assert!((b.x - 0.678).abs() < 1e-9 && (b.w - 0.228).abs() < 1e-9);
        let case = &things[1];
        assert_eq!(case.place_id.as_deref(), Some("room-id"));
        assert_eq!(case.price_cents, None);
        assert!(!case.price_seen, "no price, nothing seen");
        assert_eq!(case.sure, 1);
    }

    fn near(b: PhotoBox, want: [f64; 4]) -> bool {
        [b.x, b.y, b.w, b.h]
            .iter()
            .zip(want)
            .all(|(got, want)| (got - want).abs() < 1e-9)
    }

    #[test]
    fn reads_boxes_the_way_each_provider_writes_them() {
        let gemini = Ask::new(&[], "EUR", BoxOrder::YFirst, (1000, 500));
        let b = gemini.photo_box(&[100.0, 200.0, 300.0, 600.0]).unwrap();
        assert!(near(b, [0.2, 0.1, 0.4, 0.2]), "{b:?}");
        let pixels = Ask::new(&[], "EUR", BoxOrder::XFirst, (1568, 1032));
        let b = pixels.photo_box(&[784.0, 516.0, 1568.0, 1032.0]).unwrap();
        assert!(near(b, [0.5, 0.5, 0.5, 0.5]), "{b:?}");
        assert!(pixels.photo_box(&[1.0, 2.0, 3.0]).is_none());
        assert!(pixels.photo_box(&[500.0, 500.0, 500.0, 900.0]).is_none());
    }

    #[test]
    fn an_answer_that_isnt_json_says_so() {
        let ask = Ask::new(&[], "EUR", BoxOrder::XFirst, (10, 10));
        assert!(
            ask.read("I can see a desk with some things on it.")
                .is_err()
        );
        let found = ask.read(r#"{"items": []}"#).unwrap();
        assert_eq!(found.title, None);
        assert!(found.things.is_empty());
    }

    #[test]
    fn reads_a_receipt() {
        let ask = Ask::new(&places(), "EUR", BoxOrder::XFirst, (1000, 2000));
        let receipt = r#"{"kind": "receipt", "shop": " Currys ", "date": "2026-11-28",
          "title": "Receipt from Currys", "items": [
          {"name": "Kettle", "box": [80, 300, 920, 340], "details": [], "price": 39.99,
           "price_seen": true, "tag": "Kitchen", "place": "p1", "place_why": "",
           "sure": "sure", "ask": "", "leave_out": false}]}"#;
        let found = ask.read(receipt).unwrap();
        assert_eq!(found.kind, ScanKind::Receipt);
        assert_eq!(found.shop.as_deref(), Some("Currys"));
        assert_eq!(found.bought_on.as_deref(), Some("2026-11-28"));
        assert_eq!(found.things[0].price_cents, Some(3999));
        assert!(found.things[0].price_seen);

        let things = r#"{"kind": "things", "shop": "IKEA", "date": "2026-11-28",
          "title": "Shelf", "items": []}"#;
        let found = ask.read(things).unwrap();
        assert_eq!(found.kind, ScanKind::Things);
        assert_eq!(
            (found.shop, found.bought_on),
            (None, None),
            "only for receipts"
        );
    }
}
