//! Keeping papers, and turning one into a renewal.

use chrono::NaiveDate;
use rusqlite::{OptionalExtension, Row, params};

use super::{Paper, PaperInput, PaperKind, as_text};
use crate::renewals::day;
use crate::store::{PlaceIndex, clean, new_id, now};
use crate::{Error, RenewalInput, RenewalKind, RenewalVerb, Result, Store};

const COLUMNS: &str = "p.id, p.title, p.kind, p.for_whom, p.issuer, p.number, p.dated, p.ends,
    p.place_id, p.kept_note, p.item_id, i.name, p.renewal_id, r.name, p.note, p.created_at,
    p.updated_at, p.summary, p.facts, p.read_with, p.read_at";

const JOINS: &str = "papers p LEFT JOIN items i ON i.id = p.item_id
    LEFT JOIN renewals r ON r.id = p.renewal_id";

fn read(row: &Row, index: &PlaceIndex) -> rusqlite::Result<Paper> {
    let place_id: Option<String> = row.get(8)?;
    let kind: String = row.get(2)?;
    Ok(Paper {
        id: row.get(0)?,
        title: row.get(1)?,
        // A kind from a newer MATHOM reads as other.
        kind: serde_json::from_value(serde_json::Value::String(kind)).unwrap_or(PaperKind::Other),
        for_whom: row.get(3)?,
        issuer: row.get(4)?,
        number: row.get(5)?,
        dated: row.get(6)?,
        ends: row.get(7)?,
        place_path: place_id
            .as_deref()
            .map(|id| index.path(id))
            .unwrap_or_default(),
        place_id,
        kept_note: row.get(9)?,
        item_id: row.get(10)?,
        item_name: row.get(11)?,
        renewal_id: row.get(12)?,
        renewal_name: row.get(13)?,
        note: row.get(14)?,
        files: Vec::new(),
        summary: row.get(17)?,
        // Facts a newer MATHOM wrote in a way this one can't read are left out.
        facts: row
            .get::<_, Option<String>>(18)?
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default(),
        read_with: row.get(19)?,
        read_at: row.get(20)?,
        created_at: row.get(15)?,
        updated_at: row.get(16)?,
    })
}

fn exists(store: &Store, table: &str, id: &str) -> Result<bool> {
    let found: Option<i64> = store
        .conn
        .query_row(&format!("SELECT 1 FROM {table} WHERE id = ?1"), [id], |r| {
            r.get(0)
        })
        .optional()?;
    Ok(found.is_some())
}

/// A checked paper, ready to keep.
fn validate(input: PaperInput, store: &Store, index: &PlaceIndex) -> Result<PaperInput> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err(Error::invalid("Give it a name, like Passport."));
    }
    let date = |value: Option<String>, what: &str| -> Result<Option<String>> {
        clean(value)
            .map(|v| day(&v, what).map(|d| d.format("%Y-%m-%d").to_string()))
            .transpose()
    };
    let dated = date(input.dated, "date it's dated")?;
    let ends = date(input.ends, "end date")?;
    let place_id = clean(input.place_id);
    if let Some(id) = &place_id
        && index.get(id).is_none()
    {
        return Err(Error::NotFound("place"));
    }
    let item_id = clean(input.item_id);
    if let Some(id) = &item_id
        && !exists(store, "items", id)?
    {
        return Err(Error::NotFound("item"));
    }
    let renewal_id = clean(input.renewal_id);
    if let Some(id) = &renewal_id
        && !exists(store, "renewals", id)?
    {
        return Err(Error::NotFound("renewal"));
    }
    Ok(PaperInput {
        title,
        kind: input.kind,
        for_whom: clean(input.for_whom),
        issuer: clean(input.issuer),
        number: clean(input.number),
        dated,
        ends,
        place_id,
        kept_note: clean(input.kept_note),
        item_id,
        renewal_id,
        note: clean(input.note),
    })
}

/// The renewal a paper's end date becomes, and how early it reminds: an ID
/// takes weeks to renew, so it starts three months before.
fn renewal_kind(kind: PaperKind) -> (RenewalKind, u32) {
    match kind {
        PaperKind::Identity => (RenewalKind::Documents, 90),
        PaperKind::Insurance => (RenewalKind::Insurance, 30),
        PaperKind::Car => (RenewalKind::Car, 30),
        PaperKind::Home => (RenewalKind::Home, 30),
        _ => (RenewalKind::Documents, 30),
    }
}

impl Store {
    /// Every paper, by title.
    pub fn papers(&self) -> Result<Vec<Paper>> {
        let index = self.place_index()?;
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM {JOINS} ORDER BY p.title COLLATE NOCASE, p.created_at"
        ))?;
        let mut list = stmt
            .query_map([], |row| read(row, &index))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut files = self.paper_files(None)?;
        for paper in &mut list {
            paper.files = files.remove(&paper.id).unwrap_or_default();
        }
        Ok(list)
    }

    pub fn paper(&self, id: &str) -> Result<Paper> {
        let index = self.place_index()?;
        let mut paper = self
            .conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM {JOINS} WHERE p.id = ?1"),
                [id],
                |row| read(row, &index),
            )
            .optional()?
            .ok_or(Error::NotFound("paper"))?;
        paper.files = self.paper_files(Some(id))?.remove(id).unwrap_or_default();
        Ok(paper)
    }

    pub fn create_paper(&mut self, input: PaperInput) -> Result<Paper> {
        let index = self.place_index()?;
        let input = validate(input, self, &index)?;
        let id = new_id();
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO papers (id, title, kind, for_whom, issuer, number, dated, ends, place_id,
                kept_note, item_id, renewal_id, note, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
            params![
                id,
                input.title,
                as_text(input.kind),
                input.for_whom,
                input.issuer,
                input.number,
                input.dated,
                input.ends,
                input.place_id,
                input.kept_note,
                input.item_id,
                input.renewal_id,
                input.note,
                now()
            ],
        )?;
        super::find::index_details(&tx, &id)?;
        tx.commit()?;
        self.paper(&id)
    }

    pub fn update_paper(&mut self, id: &str, input: PaperInput) -> Result<Paper> {
        let index = self.place_index()?;
        let input = validate(input, self, &index)?;
        let tx = self.conn.transaction()?;
        let changed = tx.execute(
            "UPDATE papers SET title = ?2, kind = ?3, for_whom = ?4, issuer = ?5, number = ?6,
                dated = ?7, ends = ?8, place_id = ?9, kept_note = ?10, item_id = ?11,
                renewal_id = ?12, note = ?13, updated_at = ?14
             WHERE id = ?1",
            params![
                id,
                input.title,
                as_text(input.kind),
                input.for_whom,
                input.issuer,
                input.number,
                input.dated,
                input.ends,
                input.place_id,
                input.kept_note,
                input.item_id,
                input.renewal_id,
                input.note,
                now()
            ],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("paper"));
        }
        super::find::index_details(&tx, id)?;
        tx.commit()?;
        self.paper(id)
    }

    /// Deletes a paper, its files and the words read from them. A renewal
    /// that came from it stays.
    pub fn delete_paper(&mut self, id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let changed = tx.execute("DELETE FROM papers WHERE id = ?1", [id])?;
        if changed == 0 {
            return Err(Error::NotFound("paper"));
        }
        tx.execute("DELETE FROM paper_search WHERE paper_id = ?1", [id])?;
        tx.commit()?;
        // Its files' rows went with it (ON DELETE CASCADE).
        self.remove_paper_files(id)
    }

    /// Makes a renewal of a paper's end date, so it reminds before it ends,
    /// and links the two. Its kind, original and item come along.
    pub fn remind_paper(&mut self, id: &str, today: NaiveDate) -> Result<Paper> {
        let paper = self.paper(id)?;
        if paper.renewal_id.is_some() {
            return Ok(paper);
        }
        let Some(ends) = paper.ends else {
            return Err(Error::invalid("Say when it ends first."));
        };
        let (kind, remind_days) = renewal_kind(paper.kind);
        let renewal = self.create_renewal(
            RenewalInput {
                name: paper.title,
                kind,
                date: ends,
                verb: RenewalVerb::Ends,
                every: None,
                remind_days,
                place_id: paper.place_id,
                item_id: paper.item_id,
                note: None,
            },
            today,
        )?;
        self.conn.execute(
            "UPDATE papers SET renewal_id = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, renewal.id, now()],
        )?;
        self.paper(id)
    }
}
