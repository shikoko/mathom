//! A paper's files: its PDF, or a photo of each page. Each is copied into the
//! library, under `files/papers/<paper>/`, so moving the original breaks
//! nothing. The words on a PDF's pages are read by the screen, which already
//! opens it to draw the pages, and kept here to be found.

use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, Row, params};

use super::{PaperFile, PaperRead, as_text};
use crate::items::{Source, remove_dir, stored_name};
use crate::store::{FILES_DIR, new_id, now};
use crate::types::AttachmentKind;
use crate::{Error, Result, Store};

/// The folder in the library's files that papers' files go in.
const PAPERS_DIR: &str = "papers";

const COLUMNS: &str = "id, paper_id, file_name, path, mime, size, pages, read_by";

/// The most words kept from one page, so a strange PDF can't fill the index.
const PAGE_CHARS: usize = 100_000;

/// Keeps the words on one page of a file, in place of any read before. A
/// page with no words keeps none.
pub(super) fn put_page(
    conn: &Connection,
    paper_id: &str,
    file_id: &str,
    page: u32,
    text: &str,
) -> Result<()> {
    conn.execute(
        "DELETE FROM paper_search WHERE file_id = ?1 AND page = ?2",
        params![file_id, page],
    )?;
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Ok(());
    }
    let text = match text.char_indices().nth(PAGE_CHARS) {
        Some((cut, _)) => &text[..cut],
        None => &text,
    };
    conn.execute(
        "INSERT INTO paper_search (paper_id, file_id, page, title, details, body)
         VALUES (?1, ?2, ?3, '', '', ?4)",
        params![paper_id, file_id, page, text],
    )?;
    Ok(())
}

impl Store {
    /// Copies a file into the library as one of a paper's. The original stays
    /// where it was. A photo counts as one page; a PDF's pages are counted
    /// when its words are read.
    pub fn add_paper_file(&mut self, paper_id: &str, source: &Path) -> Result<PaperFile> {
        self.paper(paper_id)?;
        let Source {
            file_name,
            size,
            mime,
        } = Source::check(AttachmentKind::File, source)?;
        let id = new_id();
        let relative = format!(
            "{FILES_DIR}/{PAPERS_DIR}/{paper_id}/{}",
            stored_name(&id, source)
        );
        let target = self.resolve(&relative);
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::copy(source, &target)?;
        let pages = mime
            .as_deref()
            .is_some_and(|m| m.starts_with("image/"))
            .then_some(1);
        let insert = self.conn.execute(
            "INSERT INTO paper_files (id, paper_id, file_name, path, mime, size, position, pages,
                created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6,
                     (SELECT coalesce(max(position) + 1, 0) FROM paper_files WHERE paper_id = ?2),
                     ?7, ?8)",
            params![id, paper_id, file_name, relative, mime, size, pages, now()],
        );
        if let Err(error) = insert {
            let _ = fs::remove_file(&target);
            return Err(error.into());
        }
        self.touch_paper(paper_id)?;
        self.paper_file(paper_id, &id)
    }

    /// One of a paper's files, to open it.
    pub fn paper_file(&self, paper_id: &str, file_id: &str) -> Result<PaperFile> {
        self.conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM paper_files WHERE id = ?1 AND paper_id = ?2"),
                [file_id, paper_id],
                |row| self.paper_file_from_row(row),
            )
            .optional()?
            .ok_or(Error::NotFound("file"))
    }

    /// Takes a file away from its paper, with the words read from it, and
    /// off the disk.
    pub fn remove_paper_file(&mut self, paper_id: &str, file_id: &str) -> Result<()> {
        let file = self.paper_file(paper_id, file_id)?;
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM paper_files WHERE id = ?1", [file_id])?;
        tx.execute("DELETE FROM paper_search WHERE file_id = ?1", [file_id])?;
        tx.commit()?;
        match fs::remove_file(&file.path) {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
        self.touch_paper(paper_id)
    }

    /// Keeps the words read from each page of a file, first page first, in
    /// place of any read before, so they can be found.
    pub fn set_paper_pages(
        &mut self,
        paper_id: &str,
        file_id: &str,
        pages: &[String],
        read_by: PaperRead,
    ) -> Result<PaperFile> {
        self.paper_file(paper_id, file_id)?;
        let count = u32::try_from(pages.len())
            .map_err(|_| Error::invalid("That file has too many pages."))?;
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM paper_search WHERE file_id = ?1", [file_id])?;
        for (n, text) in (1u32..).zip(pages) {
            put_page(&tx, paper_id, file_id, n, text)?;
        }
        tx.execute(
            "UPDATE paper_files SET pages = ?2, read_by = ?3 WHERE id = ?1",
            params![file_id, count, as_text(read_by)],
        )?;
        tx.commit()?;
        self.paper_file(paper_id, file_id)
    }

    /// The words read from one page of a file, counted from 1.
    pub fn paper_page_text(&self, paper_id: &str, file_id: &str, page: u32) -> Result<String> {
        self.paper_file(paper_id, file_id)?;
        let text: Option<String> = self
            .conn
            .query_row(
                "SELECT body FROM paper_search WHERE file_id = ?1 AND page = ?2",
                params![file_id, page],
                |r| r.get(0),
            )
            .optional()?;
        Ok(text.unwrap_or_default())
    }

    /// Papers' files, by paper, in order: every paper's, or one's.
    pub(crate) fn paper_files(
        &self,
        only: Option<&str>,
    ) -> Result<HashMap<String, Vec<PaperFile>>> {
        let mut out: HashMap<String, Vec<PaperFile>> = HashMap::new();
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM paper_files WHERE ?1 IS NULL OR paper_id = ?1
             ORDER BY paper_id, position, created_at"
        ))?;
        let rows = stmt.query_map([only], |row| {
            Ok((row.get::<_, String>(1)?, self.paper_file_from_row(row)?))
        })?;
        for row in rows {
            let (paper, file) = row?;
            out.entry(paper).or_default().push(file);
        }
        Ok(out)
    }

    /// Removes the folder of a paper's files, once it's deleted.
    pub(crate) fn remove_paper_files(&self, paper_id: &str) -> Result<()> {
        remove_dir(&self.files_dir().join(PAPERS_DIR).join(paper_id))
    }

    fn touch_paper(&self, id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE papers SET updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(())
    }

    fn paper_file_from_row(&self, row: &Row<'_>) -> rusqlite::Result<PaperFile> {
        let read_by: Option<String> = row.get(7)?;
        Ok(PaperFile {
            id: row.get(0)?,
            file_name: row.get(2)?,
            path: self.resolve_string(&row.get::<_, String>(3)?),
            mime: row.get(4)?,
            size: row.get(5)?,
            pages: row.get(6)?,
            // A way of reading from a newer MATHOM counts as not read.
            read_by: read_by
                .and_then(|text| serde_json::from_value(serde_json::Value::String(text)).ok()),
        })
    }
}
