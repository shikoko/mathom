//! A piece's size from what a shop's page says about it: "W 70 × D 82 ×
//! H 99 cm", "Width: 70 cm", or schema.org's numbers with a unit code.
//! Metres, across its front, front to back, and tall; each only if the page
//! says.

use serde::Serialize;
use ts_rs::TS;

/// A piece's size, as far as the page says.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "ShopSize", optional_fields = nullable)]
pub struct Size {
    pub width: Option<f64>,
    pub depth: Option<f64>,
    pub height: Option<f64>,
}

impl Size {
    /// What this one doesn't say, from another.
    pub fn or(self, other: Size) -> Size {
        Size {
            width: self.width.or(other.width),
            depth: self.depth.or(other.depth),
            height: self.height.or(other.height),
        }
    }
}

/// Furniture is between these, in metres; outside them it's a misreading.
const LEAST: f64 = 0.05;
const MOST: f64 = 4.0;

/// Metres in one of a unit: words people write, and UN/CEFACT codes schema.org uses.
fn unit(word: &str) -> Option<f64> {
    match word
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase()
        .as_str()
    {
        "mm" | "mmt" | "millimetres" | "millimeters" => Some(0.001),
        "cm" | "cmt" | "centimetres" | "centimeters" => Some(0.01),
        "m" | "mtr" | "metres" | "meters" => Some(1.0),
        "in" | "inh" | "inch" | "inches" | "\"" | "”" | "''" => Some(0.0254),
        "ft" | "ftq" | "foot" | "feet" | "'" => Some(0.3048),
        _ => None,
    }
}

/// A length that could be a piece's, to the millimetre.
fn sane(m: f64) -> Option<f64> {
    (LEAST..=MOST)
        .contains(&m)
        .then_some((m * 1000.0).round() / 1000.0)
}

/// "70 cm", "0.7 m", "27.5 in": in metres.
pub fn length(text: &str) -> Option<f64> {
    let (n, rest) = number(text.trim())?;
    sane(n * unit(rest.trim())?)
}

/// schema.org's `width` and the like: "70 cm", a number with `unitCode`, or a list of them.
pub fn length_of(value: &serde_json::Value) -> Option<f64> {
    match value {
        serde_json::Value::String(s) => length(s),
        serde_json::Value::Array(list) => list.iter().find_map(length_of),
        serde_json::Value::Object(o) => {
            let n = match o.get("value")? {
                serde_json::Value::Number(n) => n.as_f64()?,
                serde_json::Value::String(s) => number(s.trim())?.0,
                _ => return None,
            };
            let per = ["unitCode", "unitText"]
                .iter()
                .find_map(|k| o.get(*k)?.as_str().and_then(unit))
                .unwrap_or(0.01);
            sane(n * per)
        }
        _ => None,
    }
}

/// A number at the start of `text` ("70", "82,5", "0.7"), and what follows it.
fn number(text: &str) -> Option<(f64, &str)> {
    let end = text
        .char_indices()
        .find(|(_, c)| !(c.is_ascii_digit() || *c == '.' || *c == ','))
        .map_or(text.len(), |(i, _)| i);
    let n = text[..end].trim_end_matches(['.', ',']).replace(',', ".");
    if n.is_empty() || n.matches('.').count() > 1 {
        return None;
    }
    Some((n.parse().ok()?, &text[end..]))
}

/// What a letter before or after a number says it is.
fn which(word: &str) -> Option<usize> {
    match word.to_ascii_lowercase().as_str() {
        "w" | "width" | "wide" | "breite" | "b" | "l" | "length" | "long" => Some(0),
        "d" | "depth" | "deep" | "tiefe" | "t" => Some(1),
        "h" | "height" | "high" | "tall" | "höhe" => Some(2),
        _ => None,
    }
}

/// The size a page's words give: three numbers with `×` between them, or each one named.
pub fn from_text(text: &str) -> Size {
    let flat: String = text
        .chars()
        .map(|c| if c == '×' || c == '*' { 'x' } else { c })
        .collect();
    by_named(&flat).or(by_times(&flat))
}

/// "Width: 70 cm", "Height 99cm", "Depth: 82 cm".
fn by_named(text: &str) -> Size {
    let mut got = [None; 3];
    let lower = text.to_ascii_lowercase();
    for (name, k) in [("width", 0), ("depth", 1), ("height", 2)] {
        let mut from = 0;
        while let Some(at) = lower[from..].find(name) {
            let after = &text[from + at + name.len()..];
            let after = after.trim_start_matches(|c: char| c == ':' || c.is_whitespace());
            if let Some(m) =
                length(after.split(['\n', ';', '|']).next().unwrap_or("")).or_else(|| {
                    let (n, rest) = number(after)?;
                    let word: String = rest
                        .trim_start()
                        .chars()
                        .take_while(|c| c.is_alphabetic() || *c == '"')
                        .collect();
                    sane(n * unit(&word)?)
                })
            {
                got[k].get_or_insert(m);
                break;
            }
            from += at + name.len();
        }
    }
    Size {
        width: got[0],
        depth: got[1],
        height: got[2],
    }
}

/// "W 70 x D 82 x H 99 cm", "70 x 82 x 99 cm", "H99 x W70 x D82cm".
fn by_times(text: &str) -> Size {
    let parts: Vec<&str> = text.split('x').collect();
    for start in 0..parts.len().saturating_sub(2) {
        let three = &parts[start..start + 3];
        let mut nums = Vec::new();
        let mut names = Vec::new();
        for (i, part) in three.iter().enumerate() {
            // The letter before the number (the end of the part before), or right before it in this part.
            let p = part.trim();
            let (lead, p) = match p.find(|c: char| c.is_ascii_digit()) {
                Some(at) => (
                    p[..at]
                        .trim()
                        .rsplit(' ')
                        .next()
                        .unwrap_or("")
                        .trim_end_matches(':'),
                    &p[at..],
                ),
                None => break,
            };
            let Some((n, rest)) = number(p) else { break };
            let rest = rest.trim_start();
            let word: String = rest
                .chars()
                .take_while(|c| c.is_alphabetic() || *c == '"' || *c == '”')
                .collect();
            nums.push((n, unit(&word).filter(|_| !word.is_empty())));
            names.push(which(lead).or_else(|| if i < 2 { None } else { which(word.as_str()) }));
            // Only the last may run on past its number.
            if i < 2 && !rest.trim().is_empty() && unit(&word).is_none() && which(&word).is_none() {
                break;
            }
        }
        if nums.len() < 3 {
            continue;
        }
        let Some(per) = nums.iter().rev().find_map(|(_, u)| *u) else {
            continue;
        };
        let metres: Vec<Option<f64>> = nums
            .iter()
            .map(|(n, u)| sane(n * u.unwrap_or(per)))
            .collect();
        if metres.iter().any(Option::is_none) {
            continue;
        }
        let mut got = [None; 3];
        let named = names.iter().all(Option::is_some) && {
            let mut seen = [false; 3];
            names
                .iter()
                .all(|k| !std::mem::replace(&mut seen[k.unwrap()], true))
        };
        for (i, m) in metres.iter().enumerate() {
            got[if named { names[i].unwrap() } else { i }] = *m;
        }
        return Size {
            width: got[0],
            depth: got[1],
            height: got[2],
        };
    }
    Size::default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn cm(w: f64, d: f64, h: f64) -> Size {
        Size {
            width: Some(w / 100.0),
            depth: Some(d / 100.0),
            height: Some(h / 100.0),
        }
    }

    fn near(a: Size, b: Size) -> bool {
        let same = |x: Option<f64>, y: Option<f64>| match (x, y) {
            (Some(x), Some(y)) => (x - y).abs() < 1e-6,
            (None, None) => true,
            _ => false,
        };
        same(a.width, b.width) && same(a.depth, b.depth) && same(a.height, b.height)
    }

    #[test]
    fn three_numbers_with_times_between() {
        assert!(near(
            from_text("Dimensions: W 70 x D 82 x H 99 cm"),
            cm(70.0, 82.0, 99.0)
        ));
        assert!(near(from_text("70 × 82 × 99 cm"), cm(70.0, 82.0, 99.0)));
        assert!(near(
            from_text("Size H99 x W70 x D82cm, oak legs"),
            cm(70.0, 82.0, 99.0)
        ));
        assert!(near(from_text("700 x 820 x 990 mm"), cm(70.0, 82.0, 99.0)));
        let inches = from_text("27.5\" x 32\" x 39\"");
        assert_eq!(inches.width, Some(0.699));
    }

    #[test]
    fn each_one_named() {
        let text = "Width: 70 cm\nDepth: 82,5 cm\nSeat height: 45 cm";
        let got = from_text(text);
        assert!((got.width.unwrap() - 0.7).abs() < 1e-9);
        assert!((got.depth.unwrap() - 0.825).abs() < 1e-9);
        // The first height named is the seat's: better than none, but it's what the page says.
        assert!((got.height.unwrap() - 0.45).abs() < 1e-9);
        assert_eq!(from_text("Height 99cm").height, Some(0.99));
    }

    #[test]
    fn nothing_from_what_isnt_a_size() {
        assert_eq!(from_text("Free delivery over 50 x 2 days"), Size::default());
        assert_eq!(from_text("Model 2024 x 3 colours"), Size::default());
        assert_eq!(from_text("1200 x 800 x 600 px"), Size::default());
    }

    #[test]
    fn schema_org_numbers() {
        assert_eq!(
            length_of(&json!({ "@type": "QuantitativeValue", "value": 70, "unitCode": "CMT" })),
            Some(0.7)
        );
        assert_eq!(
            length_of(&json!({ "value": "0.82", "unitCode": "MTR" })),
            Some(0.82)
        );
        assert_eq!(length_of(&json!("99 cm")), Some(0.99));
        assert_eq!(length_of(&json!(5)), None);
    }
}
