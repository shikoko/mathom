//! Asking the assistant a question about papers: it's given the list of
//! papers with their details and the pages that have the question's words
//! on them, and answers from those alone, saying where the answer is.

use mathom_core::{Paper, PaperSource};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::reading::between_braces;

pub const SYSTEM: &str = "\
You answer someone's question about their own papers: passports, contracts, \
insurance policies, certificates, bills, manuals and receipts. Answer only from \
what you're given: their papers with each one's details, and the pages that \
have words from the question on them. Never answer from what such papers \
usually say. When what you're given doesn't say, found is false.

- found: true only when the papers say the answer.
- short: the answer in as few words as it takes, like \"€250\", \"18 Feb 2027\", \
\"3 months\" or \"X1234567\". Empty when it takes a sentence.
- said: the answer in one plain sentence that names the paper, like \"The home \
insurance excess is €250, or €350 for escape of water.\" When found is false, \
one sentence on what the papers don't say.
- source: the id of the page (s1, s2, …) the answer is on, or of the paper \
(d1, d2, …) when it's in its details. Empty when found is false.
- quote: the words on that page that give the answer, copied exactly, a \
sentence at most. Empty when the answer is in a paper's details.";

/// The most of one page's words the assistant is shown.
const PAGE_CHARS: usize = 6_000;

/// What the assistant answered, and where in the papers it's from.
#[derive(Serialize, TS, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PaperAnswer {
    /// False when the papers don't say.
    pub found: bool,
    /// The answer in a few words, like "€250"; empty when it takes more.
    pub short: String,
    /// The answer in a sentence.
    pub said: String,
    /// The words on the page that give it, as written there.
    pub quote: String,
    /// The paper it's from, and the file and page, counted from 1, when
    /// it's on one.
    pub paper_id: Option<String>,
    pub file_id: Option<String>,
    pub page: Option<u32>,
    /// How many pages the assistant was shown.
    pub pages: u32,
    pub model: String,
    pub millis: i64,
}

/// A question about papers: the words to send, and how to read the answer.
pub struct Asking<'a> {
    pub prompt: String,
    pub schema: Value,
    papers: &'a [Paper],
    sources: &'a [PaperSource],
}

/// A paper's details on one line.
fn details(paper: &Paper) -> String {
    let mut parts = vec![paper.title.clone()];
    let mut add = |label: &str, value: &Option<String>| {
        if let Some(value) = value {
            parts.push(format!("{label}{value}"));
        }
    };
    add("for ", &paper.for_whom);
    add("from ", &paper.issuer);
    add("no. ", &paper.number);
    add("dated ", &paper.dated);
    add("ends ", &paper.ends);
    let kept = paper
        .place_path
        .iter()
        .map(|c| c.name.as_str())
        .collect::<Vec<_>>()
        .join(" › ");
    let kept = Some(kept)
        .filter(|k| !k.is_empty())
        .or(paper.kept_note.clone());
    add("original kept in ", &kept);
    add("", &paper.summary);
    for fact in &paper.facts {
        parts.push(format!("{}: {}", fact.label, fact.value));
    }
    parts.join(" · ")
}

/// Lower-case words with single spaces, to compare a quote with a page.
fn plain(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

impl<'a> Asking<'a> {
    pub fn new(
        question: &str,
        papers: &'a [Paper],
        sources: &'a [PaperSource],
        today: &str,
    ) -> Asking<'a> {
        let mut prompt = format!("Today is {today}.\n\nThe papers, as id: details\n");
        for (n, paper) in (1..).zip(papers) {
            prompt.push_str(&format!("d{n}: {}\n", details(paper)));
        }
        if sources.is_empty() {
            prompt.push_str("\nNo page has words from the question on it.\n");
        } else {
            prompt
                .push_str("\nPages with words from the question, as id: paper, page, its words\n");
        }
        for (n, source) in (1..).zip(sources) {
            let title = papers
                .iter()
                .find(|p| p.id == source.paper_id)
                .map_or("A paper", |p| p.title.as_str());
            let words = match source.words.char_indices().nth(PAGE_CHARS) {
                Some((cut, _)) => &source.words[..cut],
                None => &source.words,
            };
            prompt.push_str(&format!("s{n}: {title}, page {}\n{words}\n", source.page));
        }
        prompt.push_str(&format!("\nQuestion: {}", question.trim()));
        Asking {
            prompt,
            schema: schema(),
            papers,
            sources,
        }
    }

    /// Reads the answer. A quote that isn't on its page is left out, so
    /// nothing is shown as written there that isn't.
    pub fn read(&self, text: &str) -> Result<PaperAnswer, String> {
        let wrong = "The assistant's answer wasn't what MATHOM asked for. Try again.";
        let reply: Reply =
            serde_json::from_str(between_braces(text).ok_or(wrong)?).map_err(|_| wrong)?;
        let id = reply.source.trim();
        let number = |prefix: char| -> Option<usize> {
            id.strip_prefix(prefix)?
                .parse::<usize>()
                .ok()?
                .checked_sub(1)
        };
        let mut answer = PaperAnswer {
            found: reply.found,
            short: reply.short.trim().to_string(),
            said: reply.said.trim().to_string(),
            pages: self.sources.len() as u32,
            ..PaperAnswer::default()
        };
        if let Some(source) = number('s').and_then(|n| self.sources.get(n)) {
            answer.paper_id = Some(source.paper_id.clone());
            answer.file_id = Some(source.file_id.clone());
            answer.page = Some(source.page);
            let quote = reply.quote.trim();
            if !quote.is_empty() && plain(&source.words).contains(&plain(quote)) {
                answer.quote = quote.to_string();
            }
        } else if let Some(paper) = number('d').and_then(|n| self.papers.get(n)) {
            answer.paper_id = Some(paper.id.clone());
        }
        if !answer.found {
            answer.short.clear();
        }
        Ok(answer)
    }
}

fn schema() -> Value {
    let text = json!({ "type": "string" });
    json!({
        "type": "object",
        "properties": {
            "found": { "type": "boolean" },
            "short": text, "said": text, "source": text, "quote": text
        },
        "required": ["found", "short", "said", "source", "quote"],
        "additionalProperties": false
    })
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Reply {
    found: bool,
    short: String,
    said: String,
    source: String,
    quote: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use mathom_core::{PaperFact, PaperKind};

    fn paper(id: &str, title: &str) -> Paper {
        Paper {
            id: id.into(),
            title: title.into(),
            kind: PaperKind::Other,
            for_whom: None,
            issuer: None,
            number: None,
            dated: None,
            ends: None,
            place_id: None,
            place_path: vec![],
            kept_note: None,
            item_id: None,
            item_name: None,
            renewal_id: None,
            renewal_name: None,
            note: None,
            files: vec![],
            summary: None,
            facts: vec![],
            read_with: None,
            read_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    fn papers() -> Vec<Paper> {
        let mut passport = paper("pp", "Passport");
        passport.number = Some("X1234567".into());
        passport.ends = Some("2027-02-18".into());
        passport.kept_note = Some("blue folder".into());
        passport.facts = vec![PaperFact {
            label: "Nationality".into(),
            value: "Utopian".into(),
            file_id: None,
            page: None,
            spot: None,
        }];
        vec![passport, paper("home", "Home insurance policy")]
    }

    fn sources() -> Vec<PaperSource> {
        vec![PaperSource {
            paper_id: "home".into(),
            file_id: "pdf".into(),
            page: 2,
            words: "The excess is EUR 250 for each claim,  EUR 350 for escape of water.".into(),
        }]
    }

    #[test]
    fn gives_the_papers_details_and_the_pages() {
        let (papers, sources) = (papers(), sources());
        let ask = Asking::new(" What's the excess? ", &papers, &sources, "2026-12-16");
        assert!(ask.prompt.contains(
            "d1: Passport · no. X1234567 · ends 2027-02-18 · original kept in blue folder · Nationality: Utopian\n"
        ));
        assert!(ask.prompt.contains("d2: Home insurance policy\n"));
        assert!(
            ask.prompt
                .contains("s1: Home insurance policy, page 2\nThe excess is")
        );
        assert!(ask.prompt.ends_with("Question: What's the excess?"));
    }

    #[test]
    fn reads_where_the_answer_is() {
        let (papers, sources) = (papers(), sources());
        let ask = Asking::new("What's the excess?", &papers, &sources, "2026-12-16");
        let answer = ask
            .read(
                r#"{"found": true, "short": "EUR 250", "said": "The excess is EUR 250.",
                "source": "s1", "quote": "the excess is EUR 250 for each claim, EUR 350"}"#,
            )
            .unwrap();
        assert_eq!(answer.paper_id.as_deref(), Some("home"));
        assert_eq!(
            (answer.file_id.as_deref(), answer.page),
            (Some("pdf"), Some(2))
        );
        assert!(
            answer.quote.starts_with("the excess"),
            "spacing and case aside"
        );
        assert_eq!(answer.pages, 1);

        let made_up = ask
            .read(
                r#"{"found": true, "short": "EUR 250", "said": "", "source": "s1",
                "quote": "The excess is always EUR 250"}"#,
            )
            .unwrap();
        assert_eq!(made_up.quote, "", "not on the page");

        let details = ask
            .read(r#"{"found": true, "short": "18 Feb 2027", "said": "", "source": "d1", "quote": ""}"#)
            .unwrap();
        assert_eq!(details.paper_id.as_deref(), Some("pp"));
        assert_eq!(details.page, None);

        let none = ask
            .read(r#"{"found": false, "short": "?", "said": "No paper says.", "source": "", "quote": ""}"#)
            .unwrap();
        assert_eq!(
            (none.found, none.short.as_str(), none.paper_id),
            (false, "", None)
        );
        assert!(ask.read("I don't know.").is_err());
    }
}
