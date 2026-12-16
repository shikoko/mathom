//! Looking through a web page without a parser: its JSON-LD blocks, its
//! `<meta>` tags, its title and its words. Enough for a shop's page about
//! one product; nothing here runs what's on the page.

use serde_json::Value;

/// The `<script type="application/ld+json">` blocks a page has, read.
pub fn ld_json(html: &str) -> Vec<Value> {
    let lower = html.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(at) = lower[from..].find("<script") {
        let start = from + at;
        let Some(open_end) = lower[start..].find('>').map(|i| start + i + 1) else {
            break;
        };
        let Some(close) = lower[open_end..].find("</script").map(|i| open_end + i) else {
            break;
        };
        if lower[start..open_end].contains("application/ld+json")
            && let Ok(v) = serde_json::from_str::<Value>(html[open_end..close].trim())
        {
            out.push(v);
        }
        from = close;
    }
    out
}

/// `<meta>` tags' names (`property` or `name`) and what they say.
pub fn metas(html: &str) -> Vec<(String, String)> {
    let lower = html.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(at) = lower[from..].find("<meta") {
        let start = from + at;
        let end = lower[start..].find('>').map_or(html.len(), |i| start + i);
        let tag = &html[start..end];
        let key = attr(tag, "property").or_else(|| attr(tag, "name"));
        if let (Some(k), Some(v)) = (key, attr(tag, "content")) {
            out.push((k, decode(&v)));
        }
        from = end;
    }
    out
}

/// An attribute's value in a tag: `name="…"` or `name='…'`.
fn attr(tag: &str, name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let mut from = 0;
    while let Some(at) = lower[from..].find(name) {
        let i = from + at;
        let before = lower[..i].chars().last();
        let rest = lower[i + name.len()..].trim_start();
        if before.is_some_and(|c| c.is_whitespace()) && rest.starts_with('=') {
            let value_at = tag.len() - rest.len() + 1;
            let v = tag[value_at..].trim_start();
            let quote = v.chars().next()?;
            if quote == '"' || quote == '\'' {
                return v[1..].find(quote).map(|e| v[1..1 + e].to_string());
            }
            return Some(
                v.split_whitespace()
                    .next()?
                    .trim_end_matches('/')
                    .to_string(),
            );
        }
        from = i + name.len();
    }
    None
}

pub fn title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let open = start + lower[start..].find('>')? + 1;
    let close = open + lower[open..].find("</title")?;
    Some(decode(html[open..close].trim()))
}

/// The page's words, without its tags, scripts and styles.
pub fn text_of(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let mut out = String::new();
    let mut i = 0;
    while i < html.len() {
        if lower[i..].starts_with("<script") || lower[i..].starts_with("<style") {
            let tag = if lower[i..].starts_with("<script") {
                "</script"
            } else {
                "</style"
            };
            i = lower[i..]
                .find(tag)
                .map_or(html.len(), |e| i + e + tag.len());
            continue;
        }
        if html[i..].starts_with('<') {
            let end = html[i..].find('>').map_or(html.len(), |e| i + e + 1);
            let tag = &lower[i..end];
            let block = [
                "<br", "<p", "</p", "<li", "<tr", "</tr", "<div", "</div", "<td", "<th", "<dt",
                "<dd", "<h",
            ];
            out.push(if block.iter().any(|b| tag.starts_with(b)) {
                '\n'
            } else {
                ' '
            });
            i = end;
            continue;
        }
        let ch = html[i..].chars().next().unwrap_or(' ');
        out.push(ch);
        i += ch.len_utf8();
    }
    decode(&out)
}

/// The few HTML entities pages use in names and addresses.
pub fn decode(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .replace("&times;", "×")
        .replace("&#215;", "×")
        .replace("&amp;", "&")
}
