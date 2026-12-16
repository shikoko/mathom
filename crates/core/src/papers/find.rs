//! Finding papers by the words on their pages and in their details. Every
//! word looked for must start a word somewhere in the paper, as in the
//! items' search; the pages they're on come back with a few words around
//! each, best first.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};

use super::{Lit, PaperFact, PaperFound, PaperHit, PaperKind};
use crate::search::words;
use crate::{Result, Store};

/// The most papers found, and the places on each one's pages shown.
const PAPER_LIMIT: usize = 50;
const HITS_SHOWN: usize = 3;

/// What marks a found word in a snippet: characters no page has.
const OPEN: char = '\u{2}';
const CLOSE: char = '\u{3}';

/// The words a paper's kind is found by.
fn kind_words(kind: PaperKind) -> &'static str {
    match kind {
        PaperKind::Identity => "identity id",
        PaperKind::Home => "home house",
        PaperKind::Money => "money bank tax",
        PaperKind::Insurance => "insurance",
        PaperKind::Health => "health medical",
        PaperKind::Car => "car vehicle",
        PaperKind::Work => "work school",
        PaperKind::Manuals => "manual",
        PaperKind::Receipts => "receipt",
        PaperKind::Other => "",
    }
}

/// Rewrites the row of a paper's title and details in the index.
pub(super) fn index_details(conn: &Connection, paper_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM paper_search WHERE paper_id = ?1 AND page = 0",
        [paper_id],
    )?;
    let row: Option<(String, String, String, Option<String>)> = conn
        .query_row(
            "SELECT title, kind,
                    concat_ws(' ', for_whom, issuer, number, kept_note, note, summary), facts
             FROM papers WHERE id = ?1",
            [paper_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    if let Some((title, kind, details, facts)) = row {
        let kind = serde_json::from_value(serde_json::Value::String(kind))
            .map(kind_words)
            .unwrap_or_default();
        // The facts the assistant found are found by too, label and value.
        let facts: Vec<PaperFact> = facts
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default();
        let facts = facts
            .iter()
            .map(|f| format!("{} {}", f.label, f.value))
            .collect::<Vec<_>>()
            .join(" ");
        conn.execute(
            "INSERT INTO paper_search (paper_id, file_id, page, title, details, body)
             VALUES (?1, NULL, 0, ?2, ?3, '')",
            params![paper_id, title, format!("{kind} {details} {facts}").trim()],
        )?;
    }
    Ok(())
}

/// Splits a snippet into runs of words, lit where a word was found.
fn lit_runs(snippet: &str) -> Vec<Lit> {
    let mut out = Vec::new();
    let mut lit = false;
    for (n, part) in snippet.split([OPEN, CLOSE]).enumerate() {
        // Markers come in pairs, so every other part is lit.
        if n > 0 {
            lit = !lit;
        }
        if !part.is_empty() {
            out.push(Lit {
                text: part.to_string(),
                lit,
            });
        }
    }
    out
}

impl Store {
    /// Papers with every word of `query` on their pages or in their
    /// details, best first.
    pub fn find_in_papers(&self, query: &str) -> Result<Vec<PaperFound>> {
        let terms = words(query);
        if terms.is_empty() {
            return Ok(Vec::new());
        }
        // The papers that have every word, wherever in them.
        let mut having: Option<HashSet<String>> = None;
        for term in &terms {
            let mut stmt = self.conn.prepare(
                "SELECT DISTINCT paper_id FROM paper_search WHERE paper_search MATCH ?1",
            )?;
            let found: HashSet<String> = stmt
                .query_map([format!("\"{term}\"*")], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            having = Some(match having {
                Some(before) => before.intersection(&found).cloned().collect(),
                None => found,
            });
        }
        let having = having.unwrap_or_default();
        if having.is_empty() {
            return Ok(Vec::new());
        }
        // Then where any of them is, best first: titles count most, then
        // details, then pages.
        let any = terms
            .iter()
            .map(|t| format!("\"{t}\"*"))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut stmt = self.conn.prepare(
            "SELECT paper_id, file_id, page,
                    snippet(paper_search, 4, char(2), char(3), '…', 10),
                    snippet(paper_search, 5, char(2), char(3), '…', 14)
             FROM paper_search WHERE paper_search MATCH ?1
             ORDER BY bm25(paper_search, 0.0, 0.0, 0.0, 10.0, 3.0, 1.0)",
        )?;
        let rows = stmt.query_map([any], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, u32>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        let mut order: Vec<String> = Vec::new();
        let mut found: HashMap<String, PaperFound> = HashMap::new();
        for row in rows {
            let (paper_id, file_id, page, details, body) = row?;
            if !having.contains(&paper_id) {
                continue;
            }
            let entry = found.entry(paper_id.clone()).or_insert_with(|| {
                order.push(paper_id.clone());
                PaperFound {
                    paper_id,
                    hits: Vec::new(),
                    more_pages: 0,
                }
            });
            let (snippet, file_id, page) = if page == 0 {
                // Found in its title only: the title shows anyway.
                if !details.contains(OPEN) {
                    continue;
                }
                (details, None, None)
            } else {
                (body, file_id, Some(page))
            };
            if entry.hits.len() < HITS_SHOWN {
                entry.hits.push(PaperHit {
                    file_id,
                    page,
                    words: lit_runs(&snippet),
                });
            } else if page.is_some() {
                entry.more_pages += 1;
            }
        }
        Ok(order
            .into_iter()
            .take(PAPER_LIMIT)
            .filter_map(|id| found.remove(&id))
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::{CLOSE, OPEN, lit_runs};
    use crate::papers::Lit;

    fn lit(text: &str, lit: bool) -> Lit {
        Lit {
            text: text.into(),
            lit,
        }
    }

    #[test]
    fn splits_snippets_into_lit_runs() {
        let snippet = format!("…the {OPEN}excess{CLOSE} is €250 for {OPEN}water{CLOSE}…");
        assert_eq!(
            lit_runs(&snippet),
            [
                lit("…the ", false),
                lit("excess", true),
                lit(" is €250 for ", false),
                lit("water", true),
                lit("…", false),
            ]
        );
        assert_eq!(
            lit_runs(&format!("{OPEN}Passport{CLOSE}")),
            [lit("Passport", true)]
        );
        assert!(lit_runs("").is_empty());
    }
}
