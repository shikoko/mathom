//! Files kept with a renewal: the policy, a scan of the passport, the last
//! service report. Each is copied into the library, under
//! `files/renewals/<renewal>/`, so moving the original breaks nothing.
//!
//! A warranty kept on its item keeps its files on the item, as the item's
//! attachments: they show with the warranty, and a file added to the warranty
//! goes on the item. They're removed on the item's page.

use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use rusqlite::{OptionalExtension, Row, params};

use super::{FROM_ITEM, RenewalFile};
use crate::items::{Source, guess_label, remove_dir, stored_name};
use crate::store::{FILES_DIR, new_id, now};
use crate::types::{Attachment, AttachmentKind};
use crate::{Error, Result, Store};

/// The folder in the library's files that renewals' files go in.
const RENEWALS_DIR: &str = "renewals";

const COLUMNS: &str = "id, renewal_id, label, file_name, path, mime, size";

impl Store {
    /// Copies a file into the library and keeps it with a renewal, or for a
    /// warranty kept on its item, on the item. The original stays where it was.
    pub fn add_renewal_file(&mut self, renewal_id: &str, source: &Path) -> Result<RenewalFile> {
        if let Some(item) = renewal_id.strip_prefix(FROM_ITEM) {
            let attachment = self.add_attachment(item, AttachmentKind::File, source)?;
            return Ok(on_item(attachment));
        }
        self.ensure_renewal(renewal_id)?;
        let Source {
            file_name,
            size,
            mime,
        } = Source::check(AttachmentKind::File, source)?;
        let id = new_id();
        let relative = format!(
            "{FILES_DIR}/{RENEWALS_DIR}/{renewal_id}/{}",
            stored_name(&id, source)
        );
        let target = self.resolve(&relative);
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::copy(source, &target)?;
        let label = guess_label(&file_name);
        let insert = self.conn.execute(
            "INSERT INTO renewal_files (id, renewal_id, label, file_name, path, mime, size, position, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7,
                     (SELECT coalesce(max(position) + 1, 0) FROM renewal_files WHERE renewal_id = ?2),
                     ?8)",
            params![id, renewal_id, label, file_name, relative, mime, size, now()],
        );
        if let Err(error) = insert {
            let _ = fs::remove_file(&target);
            return Err(error.into());
        }
        self.touch_renewal(renewal_id)?;
        self.renewal_file(renewal_id, &id)
    }

    /// One of a renewal's files, to open it.
    pub fn renewal_file(&self, renewal_id: &str, file_id: &str) -> Result<RenewalFile> {
        if let Some(item) = renewal_id.strip_prefix(FROM_ITEM) {
            return match self.attachment(file_id) {
                Ok(a) if a.item_id == item && a.kind == AttachmentKind::File => Ok(on_item(a)),
                _ => Err(Error::NotFound("file")),
            };
        }
        self.conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM renewal_files WHERE id = ?1 AND renewal_id = ?2"),
                [file_id, renewal_id],
                |row| self.file_from_row(row),
            )
            .optional()?
            .ok_or(Error::NotFound("file"))
    }

    /// Takes a file away from its renewal, and off the disk.
    pub fn remove_renewal_file(&mut self, renewal_id: &str, file_id: &str) -> Result<()> {
        if renewal_id.starts_with(FROM_ITEM) {
            return Err(Error::invalid(
                "A warranty's files are removed on its item's page.",
            ));
        }
        let file = self.renewal_file(renewal_id, file_id)?;
        self.conn
            .execute("DELETE FROM renewal_files WHERE id = ?1", [file_id])?;
        match fs::remove_file(&file.path) {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
        self.touch_renewal(renewal_id)
    }

    /// Every renewal's files, by renewal, oldest first: `item:<id>` for the
    /// files on an item with a warranty.
    pub(crate) fn renewal_files(&self) -> Result<HashMap<String, Vec<RenewalFile>>> {
        let mut out: HashMap<String, Vec<RenewalFile>> = HashMap::new();
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM renewal_files ORDER BY renewal_id, position, created_at"
        ))?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(1)?, self.file_from_row(row)?))
        })?;
        for row in rows {
            let (renewal, file) = row?;
            out.entry(renewal).or_default().push(file);
        }
        // An item's files have the same columns, item for renewal.
        let mut stmt = self.conn.prepare(
            "SELECT id, item_id, label, file_name, path, mime, size FROM attachments
             WHERE kind = 'file' AND item_id IN (SELECT id FROM items WHERE warranty_until IS NOT NULL)
             ORDER BY item_id, position, created_at",
        )?;
        let rows = stmt.query_map([], |row| {
            let file = RenewalFile {
                on_item: true,
                ..self.file_from_row(row)?
            };
            Ok((format!("{FROM_ITEM}{}", row.get::<_, String>(1)?), file))
        })?;
        for row in rows {
            let (renewal, file) = row?;
            out.entry(renewal).or_default().push(file);
        }
        Ok(out)
    }

    /// Removes the folder of a renewal's files, once it's deleted.
    pub(crate) fn remove_renewal_files(&self, renewal_id: &str) -> Result<()> {
        remove_dir(&self.files_dir().join(RENEWALS_DIR).join(renewal_id))
    }

    fn ensure_renewal(&self, id: &str) -> Result<()> {
        let found: Option<i64> = self
            .conn
            .query_row("SELECT 1 FROM renewals WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        found.map(|_| ()).ok_or(Error::NotFound("renewal"))
    }

    fn touch_renewal(&self, id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE renewals SET updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(())
    }

    fn file_from_row(&self, row: &Row<'_>) -> rusqlite::Result<RenewalFile> {
        Ok(RenewalFile {
            id: row.get(0)?,
            label: row.get(2)?,
            file_name: row.get(3)?,
            path: self.resolve_string(&row.get::<_, String>(4)?),
            mime: row.get(5)?,
            size: row.get(6)?,
            on_item: false,
        })
    }
}

fn on_item(a: Attachment) -> RenewalFile {
    RenewalFile {
        id: a.id,
        label: a.label,
        file_name: a.file_name,
        path: a.path,
        mime: a.mime,
        size: a.size,
        on_item: true,
    }
}
