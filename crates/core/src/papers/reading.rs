//! What the assistant reads off a paper, kept with it, and the pages a
//! question about papers is answered from.

use rusqlite::params;

use super::files::put_page;
use super::find::index_details;
use super::{PaperFact, PaperKind, PaperRead, PaperReading, PaperReadout, PaperSource, as_text};
use crate::renewals::day;
use crate::search::words;
use crate::store::now;
use crate::{Result, Store};

/// The most facts kept from one reading.
const MOST_FACTS: usize = 24;

/// Words a question is made of that say nothing about what's asked. Left
/// in, they'd pick pages for having "the" on them.
const ASKING_WORDS: &[&str] = &[
    "a", "about", "am", "an", "and", "any", "are", "as", "at", "be", "by", "can", "could", "did",
    "do", "does", "for", "from", "get", "got", "has", "have", "how", "i", "if", "in", "is", "it",
    "its", "long", "many", "me", "much", "my", "of", "on", "or", "our", "s", "say", "says",
    "should", "that", "the", "their", "there", "this", "to", "until", "us", "was", "we", "were",
    "what", "whats", "when", "where", "which", "who", "whose", "why", "will", "with", "would",
    "you", "your",
];

/// Trimmed, and null when there's nothing left.
fn clean(text: Option<String>) -> Option<String> {
    text.map(|t| t.trim().to_string()).filter(|t| !t.is_empty())
}

/// A day as the core keeps it, or null when it isn't one.
fn as_day(text: Option<String>) -> Option<String> {
    clean(text)
        .and_then(|t| day(&t, "date").ok())
        .map(|d| d.format("%Y-%m-%d").to_string())
}

impl Store {
    /// Keeps what the assistant read off a paper. Its details fill in only
    /// what the paper doesn't say yet, and its kind only when that's
    /// "other"; its title replaces the paper's when `retitle` (the name was
    /// only guessed from the file's). The facts and summary replace any
    /// read before, and the words on photos of pages can be found from now.
    pub fn keep_paper_reading(
        &mut self,
        id: &str,
        reading: PaperReading,
        retitle: bool,
    ) -> Result<PaperReadout> {
        let paper = self.paper(id)?;
        let mut filled: Vec<String> = Vec::new();
        let title = match clean(reading.title) {
            Some(title) if retitle && title != paper.title => {
                filled.push("title".into());
                title
            }
            _ => paper.title.clone(),
        };
        let kind = match reading.kind {
            Some(kind) if paper.kind == PaperKind::Other && kind != PaperKind::Other => {
                filled.push("kind".into());
                kind
            }
            _ => paper.kind,
        };
        let mut fill = |name: &str, have: Option<String>, read: Option<String>| match have {
            Some(have) => Some(have),
            None => {
                let read = clean(read);
                if read.is_some() {
                    filled.push(name.into());
                }
                read
            }
        };
        let for_whom = fill("forWhom", paper.for_whom, reading.for_whom);
        let issuer = fill("issuer", paper.issuer, reading.issuer);
        let number = fill("number", paper.number, reading.number);
        let dated = fill("dated", paper.dated, as_day(reading.dated));
        let ends = fill("ends", paper.ends, as_day(reading.ends));

        // Facts only on this paper's own files and pages.
        let on_paper = |file_id: &Option<String>, page: Option<u32>| match file_id {
            None => true,
            Some(file_id) => paper.files.iter().any(|f| {
                &f.id == file_id && page.is_none_or(|p| p >= 1 && f.pages.is_none_or(|n| p <= n))
            }),
        };
        let facts: Vec<PaperFact> = reading
            .facts
            .into_iter()
            .map(|f| PaperFact {
                label: f.label.trim().to_string(),
                value: f.value.trim().to_string(),
                ..f
            })
            .filter(|f| !f.label.is_empty() && !f.value.is_empty())
            .filter(|f| on_paper(&f.file_id, f.page))
            .map(|f| match f.file_id {
                Some(_) => f,
                None => PaperFact {
                    page: None,
                    spot: None,
                    ..f
                },
            })
            .take(MOST_FACTS)
            .collect();
        let facts = (!facts.is_empty())
            .then(|| serde_json::to_string(&facts))
            .transpose()
            .map_err(|e| crate::Error::invalid(e.to_string()))?;

        let tx = self.conn.transaction()?;
        for (file_id, page, text) in &reading.pages {
            let Some(file) = paper.files.iter().find(|f| &f.id == file_id) else {
                continue;
            };
            let photo = file
                .mime
                .as_deref()
                .is_some_and(|m| m.starts_with("image/"));
            if *page < 1 || (photo && *page != 1) || file.pages.is_some_and(|n| *page > n) {
                continue;
            }
            put_page(&tx, id, file_id, *page, text)?;
            if photo {
                tx.execute(
                    "UPDATE paper_files SET pages = 1, read_by = ?2 WHERE id = ?1",
                    params![file_id, as_text(PaperRead::Assistant)],
                )?;
            }
        }
        tx.execute(
            "UPDATE papers SET title = ?2, kind = ?3, for_whom = ?4, issuer = ?5, number = ?6,
                dated = ?7, ends = ?8, summary = ?9, facts = ?10, read_with = ?11, read_at = ?12,
                updated_at = ?12
             WHERE id = ?1",
            params![
                id,
                title,
                as_text(kind),
                for_whom,
                issuer,
                number,
                dated,
                ends,
                clean(reading.summary),
                facts,
                clean(Some(reading.model)),
                now()
            ],
        )?;
        index_details(&tx, id)?;
        tx.commit()?;
        Ok(PaperReadout {
            paper: self.paper(id)?,
            filled,
        })
    }

    /// The pages most about a question, best first, up to `most`: those
    /// with its words on them, leaving out the words every question has.
    pub fn paper_sources(&self, question: &str, most: usize) -> Result<Vec<PaperSource>> {
        let mut terms: Vec<String> = Vec::new();
        for word in words(question) {
            if !ASKING_WORDS.contains(&word.as_str()) && !terms.contains(&word) {
                terms.push(word);
            }
        }
        if terms.is_empty() {
            return Ok(Vec::new());
        }
        let any = terms
            .iter()
            .map(|t| format!("\"{t}\"*"))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut stmt = self.conn.prepare(
            "SELECT paper_id, file_id, page, body FROM paper_search
             WHERE paper_search MATCH ?1 AND page > 0 AND file_id IS NOT NULL
             ORDER BY bm25(paper_search, 0.0, 0.0, 0.0, 10.0, 3.0, 1.0)
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![any, most as i64], |r| {
            Ok(PaperSource {
                paper_id: r.get(0)?,
                file_id: r.get(1)?,
                page: r.get(2)?,
                words: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}
