//! Asking the assistant to read one paper: what it is, its details, the
//! facts worth having to hand, and the words on pages that are pictures.

use mathom_core::{PaperFact, PaperReading};
use serde::Deserialize;
use serde_json::{Value, json};

use super::super::boxes::BoxOrder;

pub const SYSTEM: &str = "\
You help someone keep their important papers in order: passports, contracts, \
insurance policies, certificates, bills, manuals and receipts. You're shown one \
paper's pages, as pictures, as the words read off a PDF, or both. Say what it is \
and what's worth having to hand. The owner relies on it, so write only what the \
pages say.

- kind: identity for passports, ID cards, birth and marriage certificates; home \
for a lease or deeds, energy certificates and the home's bills; money for bank, \
pension and tax; insurance; health; car; work for work and school, like \
contracts and diplomas; manuals; receipts for receipts, invoices and \
guarantees; otherwise other.
- title: what it is in a few words, the way the owner would file it, like \
\"Passport\", \"Home insurance policy\" or \"Tenancy agreement\". No dates or \
numbers.
- for_whom: who or what it's for, as written: a person's name, a car or an \
address. Empty when it doesn't say.
- issuer: who issued it: the office, company, insurer or shop. Empty when it \
doesn't say.
- number: its own number, like the passport, policy, contract, account or \
invoice number. Empty when there's none.
- dated: the day it was issued, signed or starts, as YYYY-MM-DD. Empty when it \
doesn't say.
- ends: the day it expires or ends, as YYYY-MM-DD. Empty when it doesn't end or \
doesn't say.
- summary: one or two plain sentences on what it is and what it means for the \
owner, like \"Covers the flat's contents up to €40,000; the excess is €250.\"
- facts: up to 12 things worth having to hand that the fields above don't hold, \
each a short label and the value exactly as written, like Excess, Notice period, \
Renews on, Phone for claims or IBAN. page: the id of the page it's on. box: \
where it is on that page when the page is a picture, tightly around the value; \
[] when the page came as words.
- pages: for each page that's a picture, all its words in reading order, as \
written. Leave out pages that came as words.";

/// One page the assistant is shown: a picture, or the words read off it.
pub enum Shown {
    Picture {
        file_id: String,
        page: u32,
        size: (u32, u32),
    },
    Words {
        file_id: String,
        page: u32,
        file_name: String,
        words: String,
    },
}

impl Shown {
    fn at(&self) -> (&str, u32) {
        match self {
            Shown::Picture { file_id, page, .. } | Shown::Words { file_id, page, .. } => {
                (file_id, *page)
            }
        }
    }
}

/// Reading one paper: the words to send, and how to read the answer back.
pub struct PaperAsk {
    pub prompt: String,
    pub schema: Value,
    shown: Vec<Shown>,
    order: BoxOrder,
}

const KINDS: [&str; 10] = [
    "identity",
    "home",
    "money",
    "insurance",
    "health",
    "car",
    "work",
    "manuals",
    "receipts",
    "other",
];

impl PaperAsk {
    /// The pictures among `shown` go with the words, in the same order.
    pub fn new(title: &str, shown: Vec<Shown>, order: BoxOrder, today: &str) -> PaperAsk {
        let mut prompt = format!("Today is {today}. The owner calls this paper \"{title}\".\n\n");
        prompt.push_str("Its pages in order, as id: what's shown\n");
        let mut pictures = 0;
        for (n, page) in (1..).zip(&shown) {
            match page {
                Shown::Picture { .. } => {
                    pictures += 1;
                    prompt.push_str(&format!("s{n}: picture {pictures}\n"));
                }
                Shown::Words {
                    page,
                    file_name,
                    words,
                    ..
                } => prompt.push_str(&format!(
                    "s{n}: the words on page {page} of {file_name}:\n{words}\n"
                )),
            }
        }
        prompt.push_str("\nRead this paper.");
        PaperAsk {
            prompt,
            schema: schema(order),
            shown,
            order,
        }
    }

    /// The page a short id names: `s1` is the first shown.
    fn page(&self, id: &str) -> Option<&Shown> {
        let n = id.trim().strip_prefix(['s', 'S'])?.parse::<usize>().ok()?;
        self.shown.get(n.checked_sub(1)?)
    }

    /// Reads the assistant's answer into what's kept.
    pub fn read(&self, text: &str, model: String) -> Result<PaperReading, String> {
        let wrong = "The assistant's answer wasn't what MATHOM asked for. Try again.";
        let json = between_braces(text).ok_or(wrong)?;
        let reply: Reply = serde_json::from_str(json).map_err(|_| wrong)?;
        let facts = reply
            .facts
            .into_iter()
            .map(|f| {
                let shown = self.page(&f.page);
                let spot = match shown {
                    Some(Shown::Picture { size, .. }) => self.order.spot(&f.r#box, *size),
                    _ => None,
                };
                PaperFact {
                    label: f.label,
                    value: f.value,
                    file_id: shown.map(|s| s.at().0.to_string()),
                    page: shown.map(|s| s.at().1),
                    spot,
                }
            })
            .collect();
        let pages = reply
            .pages
            .into_iter()
            .filter_map(|p| match self.page(&p.page)? {
                Shown::Picture { file_id, page, .. } => Some((file_id.clone(), *page, p.words)),
                Shown::Words { .. } => None,
            })
            .collect();
        let filled = |text: String| Some(text.trim().to_string()).filter(|t| !t.is_empty());
        Ok(PaperReading {
            kind: serde_json::from_value(Value::String(reply.kind.trim().to_lowercase())).ok(),
            title: filled(reply.title),
            for_whom: filled(reply.for_whom),
            issuer: filled(reply.issuer),
            number: filled(reply.number),
            dated: filled(reply.dated),
            ends: filled(reply.ends),
            summary: filled(reply.summary),
            facts,
            pages,
            model,
        })
    }
}

/// The answer's shape: every field required and nothing else allowed, as
/// OpenAI's strict mode needs.
fn schema(order: BoxOrder) -> Value {
    let text = json!({ "type": "string" });
    let date = json!({ "type": "string", "description": "YYYY-MM-DD, or empty" });
    json!({
        "type": "object",
        "properties": {
            "kind": { "type": "string", "enum": KINDS },
            "title": text, "for_whom": text, "issuer": text, "number": text,
            "dated": date, "ends": date, "summary": text,
            "facts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "label": text, "value": text, "page": text,
                        "box": { "type": "array", "items": { "type": "integer" }, "description": order.note() }
                    },
                    "required": ["label", "value", "page", "box"],
                    "additionalProperties": false
                }
            },
            "pages": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": { "page": text, "words": text },
                    "required": ["page", "words"],
                    "additionalProperties": false
                }
            }
        },
        "required": [
            "kind", "title", "for_whom", "issuer", "number", "dated", "ends", "summary", "facts",
            "pages"
        ],
        "additionalProperties": false
    })
}

/// The JSON in an answer, without any words or code fences around it.
pub fn between_braces(text: &str) -> Option<&str> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    (end > start).then(|| &text[start..=end])
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Reply {
    kind: String,
    title: String,
    for_whom: String,
    issuer: String,
    number: String,
    dated: String,
    ends: String,
    summary: String,
    facts: Vec<Fact>,
    pages: Vec<PageWords>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Fact {
    label: String,
    value: String,
    page: String,
    r#box: Vec<f64>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct PageWords {
    page: String,
    words: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use mathom_core::PaperKind;

    fn ask() -> PaperAsk {
        let shown = vec![
            Shown::Picture {
                file_id: "photo".into(),
                page: 1,
                size: (1000, 1400),
            },
            Shown::Words {
                file_id: "pdf".into(),
                page: 2,
                file_name: "Policy.pdf".into(),
                words: "The excess is EUR 250.".into(),
            },
        ];
        PaperAsk::new("Scan 12", shown, BoxOrder::XFirst, "2026-12-16")
    }

    #[test]
    fn shows_the_pages_in_order_by_short_ids() {
        let ask = ask();
        assert!(ask.prompt.starts_with("Today is 2026-12-16."));
        assert!(ask.prompt.contains("\"Scan 12\""));
        assert!(ask.prompt.contains(
            "s1: picture 1\ns2: the words on page 2 of Policy.pdf:\nThe excess is EUR 250.\n"
        ));
        let required = ask.schema["required"].as_array().unwrap();
        assert_eq!(
            required.len(),
            ask.schema["properties"].as_object().unwrap().len()
        );
        assert_eq!(ask.schema["properties"]["kind"]["enum"][9], "other");
    }

    #[test]
    fn reads_an_answer_into_what_is_kept() {
        let text = r#"Here it is: {"kind": "Insurance", "title": " Home insurance ",
          "for_whom": "", "issuer": "Brightside", "number": "HX-1", "dated": "2026-01-01",
          "ends": "", "summary": "Covers the flat.",
          "facts": [
            {"label": "Phone for claims", "value": "0800 123", "page": "s1", "box": [100, 700, 400, 740]},
            {"label": "Excess", "value": "EUR 250", "page": "s2", "box": [1, 2, 3, 4]},
            {"label": "Somewhere", "value": "x", "page": "s9", "box": []}
          ],
          "pages": [{"page": "s1", "words": "Claims line 0800 123"},
                    {"page": "s2", "words": "came as words, so left out"}]}"#;
        let read = ask().read(text, "gpt-6-luna".into()).unwrap();
        assert_eq!(read.kind, Some(PaperKind::Insurance));
        assert_eq!(read.title.as_deref(), Some("Home insurance"));
        assert_eq!(read.for_whom, None);
        assert_eq!(read.number.as_deref(), Some("HX-1"));
        assert_eq!(read.model, "gpt-6-luna");
        let [phone, excess, nowhere] = &read.facts[..] else {
            panic!("{:?}", read.facts)
        };
        assert_eq!(
            (phone.file_id.as_deref(), phone.page),
            (Some("photo"), Some(1))
        );
        let spot = phone.spot.unwrap();
        assert!((spot.x - 0.1).abs() < 1e-9 && (spot.h - 0.04).abs() < 1e-9);
        assert_eq!(excess.page, Some(2));
        assert!(excess.spot.is_none(), "a page of words has no picture");
        assert_eq!(nowhere.file_id, None);
        assert_eq!(
            read.pages,
            [("photo".into(), 1, "Claims line 0800 123".into())]
        );
    }

    #[test]
    fn an_answer_that_isnt_json_says_so() {
        assert!(ask().read("It's an insurance policy.", "m".into()).is_err());
        let empty = ask().read(r#"{"kind": "spaceship"}"#, "m".into()).unwrap();
        assert_eq!(empty.kind, None);
        assert!(empty.facts.is_empty());
    }
}
