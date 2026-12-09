use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use chrono::NaiveDate;
use rusqlite::{Connection, OptionalExtension, Params, params};

use crate::model::{
    Attachment, AttachmentKind, FieldKind, Item, ItemField, ItemFilter, ItemInput, ItemSummary,
};
use crate::search;
use crate::store::{FILES_DIR, PlaceIndex, clean, new_id, now};
use crate::{Error, Result, Store};

/// Columns for an [`ItemSummary`], selected from `items i`. Tags come back
/// joined with the unit separator, which can't be typed into a tag.
const SUMMARY_COLUMNS: &str = "i.id, i.name, i.place_id, i.price_cents, i.currency, i.purchased_on,
    i.warranty_until, i.created_at,
    (SELECT a.path FROM attachments a WHERE a.item_id = i.id AND a.kind = 'photo'
     ORDER BY a.position, a.created_at LIMIT 1),
    (SELECT group_concat(t.tag, char(31)) FROM item_tags t WHERE t.item_id = i.id)";

impl Store {
    /// Runs `SELECT <summary columns> FROM items i <tail>`.
    pub(crate) fn query_summaries<P: Params>(
        &self,
        index: &PlaceIndex,
        tail: &str,
        params: P,
    ) -> Result<Vec<ItemSummary>> {
        let sql = format!("SELECT {SUMMARY_COLUMNS} FROM items i {tail}");
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt
            .query_map(params, |row| {
                let place_id: Option<String> = row.get(2)?;
                let cover: Option<String> = row.get(8)?;
                let tags: Option<String> = row.get(9)?;
                Ok((
                    ItemSummary {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        room_id: None,
                        zone_id: None,
                        level_id: None,
                        place_path: Vec::new(),
                        price_cents: row.get(3)?,
                        currency: row.get(4)?,
                        purchased_on: row.get(5)?,
                        warranty_until: row.get(6)?,
                        tags: split_tags(tags),
                        cover: None,
                        created_at: row.get(7)?,
                        place_id,
                    },
                    cover,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows
            .into_iter()
            .map(|(mut summary, cover)| {
                if let Some(place_id) = summary.place_id.as_deref() {
                    summary.place_path = index.path(place_id);
                    summary.room_id = index.room_of(place_id);
                    summary.zone_id = index.zone_of(place_id);
                    summary.level_id = index.level_of(place_id);
                }
                summary.cover = cover.map(|path| self.resolve_string(&path));
                summary
            })
            .collect())
    }

    /// Items, alphabetically. With a place, only what's in it or inside it.
    pub fn items(&self, filter: &ItemFilter) -> Result<Vec<ItemSummary>> {
        let index = self.place_index()?;
        match filter.place_id.as_deref() {
            None => self.query_summaries(&index, "ORDER BY i.name COLLATE NOCASE", []),
            Some(place_id) => {
                if index.get(place_id).is_none() {
                    return Err(Error::NotFound("place"));
                }
                let ids = serde_json::to_string(&index.subtree(place_id))?;
                self.query_summaries(
                    &index,
                    "WHERE i.place_id IN (SELECT value FROM json_each(?1)) ORDER BY i.name COLLATE NOCASE",
                    [ids],
                )
            }
        }
    }

    pub fn item(&self, id: &str) -> Result<Item> {
        let index = self.place_index()?;
        let summary = self
            .query_summaries(&index, "WHERE i.id = ?1", [id])?
            .into_iter()
            .next()
            .ok_or(Error::NotFound("item"))?;
        let (purchased_from, serial, notes, updated_at) = self.conn.query_row(
            "SELECT purchased_from, serial, notes, updated_at FROM items WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;
        let (photos, files) = self
            .attachments_of(id)?
            .into_iter()
            .partition(|a| a.kind == AttachmentKind::Photo);
        Ok(Item {
            summary,
            purchased_from,
            serial,
            notes,
            updated_at,
            fields: fields_of(&self.conn, id)?,
            photos,
            files,
        })
    }

    pub fn create_item(&mut self, input: ItemInput) -> Result<Item> {
        let index = self.place_index()?;
        let item = validate(input, &index)?;
        let id = new_id();
        let tx = self.conn.transaction()?;
        insert_item(&tx, &index, &item, &id, &now())?;
        tx.commit()?;
        self.item(&id)
    }

    /// Replaces every field of an item with `input`.
    pub fn update_item(&mut self, id: &str, input: ItemInput) -> Result<Item> {
        let index = self.place_index()?;
        let item = validate(input, &index)?;
        let tx = self.conn.transaction()?;
        let changed = tx.execute(
            "UPDATE items SET name = ?2, place_id = ?3, price_cents = ?4, currency = ?5,
                purchased_on = ?6, purchased_from = ?7, serial = ?8, warranty_until = ?9,
                notes = ?10, updated_at = ?11
             WHERE id = ?1",
            params![
                id,
                item.name,
                item.place_id,
                item.price_cents,
                item.currency,
                item.purchased_on,
                item.purchased_from,
                item.serial,
                item.warranty_until,
                item.notes,
                now()
            ],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("item"));
        }
        write_tags(&tx, id, &item.tags)?;
        write_fields(&tx, id, &item.fields)?;
        search::reindex_item(&tx, &index, id)?;
        tx.commit()?;
        self.item(id)
    }

    /// Deletes an item with its photos and files.
    pub fn delete_item(&mut self, id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let deleted = tx.execute("DELETE FROM items WHERE id = ?1", [id])?;
        if deleted == 0 {
            return Err(Error::NotFound("item"));
        }
        tx.execute("DELETE FROM item_search WHERE item_id = ?1", [id])?;
        tx.commit()?;
        remove_dir(&self.files_dir().join(id))?;
        Ok(())
    }

    /// Copies a photo or file into the library and attaches it to an item.
    /// The original stays where it was.
    pub fn add_attachment(
        &mut self,
        item_id: &str,
        kind: AttachmentKind,
        source: &Path,
    ) -> Result<Attachment> {
        self.ensure_item(item_id)?;
        let Source {
            file_name,
            size,
            mime,
        } = Source::check(kind, source)?;

        let id = new_id();
        let stored = stored_name(&id, source);
        let relative = format!("{FILES_DIR}/{item_id}/{stored}");
        let target = self.resolve(&relative);
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::copy(source, &target)?;

        let label = match kind {
            AttachmentKind::File => guess_label(&file_name),
            AttachmentKind::Photo => None,
        };
        let created_at = now();
        let insert = self.conn.execute(
            "INSERT INTO attachments (id, item_id, kind, label, file_name, path, mime, size, position, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                     (SELECT coalesce(max(position) + 1, 0) FROM attachments WHERE item_id = ?2 AND kind = ?3),
                     ?9)",
            params![id, item_id, kind.as_str(), label, file_name, relative, mime, size, created_at],
        );
        if let Err(error) = insert {
            let _ = fs::remove_file(&target);
            return Err(error.into());
        }
        self.touch_item(item_id)?;
        Ok(Attachment {
            id,
            item_id: item_id.to_string(),
            kind,
            label,
            file_name,
            path: target.to_string_lossy().into_owned(),
            mime,
            size,
            created_at,
        })
    }

    pub fn attachment(&self, id: &str) -> Result<Attachment> {
        self.conn
            .query_row(
                &format!("SELECT {ATTACHMENT_COLUMNS} FROM attachments WHERE id = ?1"),
                [id],
                |row| self.attachment_from_row(row),
            )
            .optional()?
            .ok_or(Error::NotFound("file"))
    }

    /// Removes a photo or file from its item and from disk. Returns the item's id.
    pub fn remove_attachment(&mut self, id: &str) -> Result<String> {
        let attachment = self.attachment(id)?;
        self.conn
            .execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        match fs::remove_file(&attachment.path) {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
        self.touch_item(&attachment.item_id)?;
        Ok(attachment.item_id)
    }

    fn attachments_of(&self, item_id: &str) -> Result<Vec<Attachment>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ATTACHMENT_COLUMNS} FROM attachments WHERE item_id = ?1
             ORDER BY kind, position, created_at"
        ))?;
        let rows = stmt
            .query_map([item_id], |row| self.attachment_from_row(row))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    fn attachment_from_row(&self, row: &rusqlite::Row<'_>) -> rusqlite::Result<Attachment> {
        let kind: String = row.get(2)?;
        let path: String = row.get(5)?;
        Ok(Attachment {
            id: row.get(0)?,
            item_id: row.get(1)?,
            kind: if kind == "photo" {
                AttachmentKind::Photo
            } else {
                AttachmentKind::File
            },
            label: row.get(3)?,
            file_name: row.get(4)?,
            path: self.resolve_string(&path),
            mime: row.get(6)?,
            size: row.get(7)?,
            created_at: row.get(8)?,
        })
    }

    fn ensure_item(&self, id: &str) -> Result<()> {
        let found: Option<i64> = self
            .conn
            .query_row("SELECT 1 FROM items WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        found.map(|_| ()).ok_or(Error::NotFound("item"))
    }

    pub(crate) fn touch_item(&self, id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE items SET updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(())
    }
}

/// A photo or file about to be added, checked.
pub(crate) struct Source {
    pub file_name: String,
    pub size: i64,
    pub mime: Option<String>,
}

impl Source {
    pub fn check(kind: AttachmentKind, source: &Path) -> Result<Source> {
        let file_name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| "file".to_string());
        let meta = fs::metadata(source)
            .map_err(|_| Error::invalid(format!("Couldn't read {file_name}.")))?;
        if !meta.is_file() {
            return Err(Error::invalid(format!("{file_name} isn't a file.")));
        }
        let mime = mime_guess::from_path(source)
            .first()
            .map(|m| m.essence_str().to_string());
        if kind == AttachmentKind::Photo
            && !mime.as_deref().is_some_and(|m| m.starts_with("image/"))
        {
            return Err(Error::invalid(format!("{file_name} isn't a picture.")));
        }
        Ok(Source {
            file_name,
            size: i64::try_from(meta.len()).unwrap_or(i64::MAX),
            mime,
        })
    }
}

/// The name a copy is stored under: its id, with the original's extension
/// when it has a sensible one.
pub(crate) fn stored_name(id: &str, original: &Path) -> String {
    let extension = original
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|e| e.len() <= 10 && e.chars().all(|c| c.is_ascii_alphanumeric()));
    match extension {
        Some(extension) => format!("{id}.{extension}"),
        None => id.to_string(),
    }
}

pub(crate) const ATTACHMENT_COLUMNS: &str =
    "id, item_id, kind, label, file_name, path, mime, size, created_at";

/// An [`ItemInput`] that has passed validation.
pub(crate) struct CleanItem {
    pub name: String,
    pub place_id: Option<String>,
    pub price_cents: Option<i64>,
    pub currency: Option<String>,
    pub purchased_on: Option<String>,
    pub purchased_from: Option<String>,
    pub serial: Option<String>,
    pub warranty_until: Option<String>,
    pub notes: Option<String>,
    pub tags: Vec<String>,
    pub fields: Vec<ItemField>,
}

pub(crate) fn validate(input: ItemInput, index: &PlaceIndex) -> Result<CleanItem> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(Error::invalid("Give the item a name."));
    }
    if name.chars().count() > 200 {
        return Err(Error::invalid("That name is too long."));
    }
    let place_id = clean(input.place_id);
    if let Some(place_id) = place_id.as_deref()
        && index.get(place_id).is_none()
    {
        return Err(Error::NotFound("place"));
    }
    if input.price_cents.is_some_and(|p| p < 0) {
        return Err(Error::invalid("The price can't be negative."));
    }
    let currency = clean(input.currency).map(|c| c.to_ascii_uppercase());
    if let Some(code) = currency.as_deref()
        && !(code.len() == 3 && code.chars().all(|c| c.is_ascii_alphabetic()))
    {
        return Err(Error::invalid(
            "Use a three-letter currency code, like EUR.",
        ));
    }
    let mut tags: Vec<String> = Vec::new();
    for tag in input.tags {
        let tag = tag.trim().replace(char::from(31), "");
        if !tag.is_empty() && !tags.iter().any(|t| t.eq_ignore_ascii_case(&tag)) {
            tags.push(tag);
        }
    }
    if tags.len() > 30 {
        return Err(Error::invalid("That's a lot of tags. Keep it to 30."));
    }
    let mut fields = Vec::new();
    for field in input.fields {
        if let Some(field) = clean_field(field)? {
            fields.push(field);
        }
    }
    if fields.len() > 50 {
        return Err(Error::invalid("That's a lot of fields. Keep it to 50."));
    }
    Ok(CleanItem {
        name,
        place_id,
        price_cents: input.price_cents,
        currency,
        purchased_on: date(input.purchased_on, "purchase date")?,
        purchased_from: clean(input.purchased_from),
        serial: clean(input.serial),
        warranty_until: date(input.warranty_until, "warranty end")?,
        notes: clean(input.notes),
        tags,
        fields,
    })
}

/// Checks a field added by hand. An empty one is dropped; a link without a
/// scheme gets https.
fn clean_field(field: ItemField) -> Result<Option<ItemField>> {
    let label = field.label.trim().to_string();
    let value = field.value.trim().to_string();
    if value.is_empty() {
        return Ok(None);
    }
    if label.is_empty() {
        return Err(Error::invalid("Give each field a name."));
    }
    if label.chars().count() > 60 {
        return Err(Error::invalid(format!(
            "The field name \"{label}\" is too long."
        )));
    }
    let value = match field.kind {
        FieldKind::Text => {
            if value.chars().count() > 2000 {
                return Err(Error::invalid(format!("{label} is too long.")));
            }
            value
        }
        FieldKind::Number => {
            let number = value.replace([' ', '\u{a0}'], "");
            let number = if number.contains('.') {
                number.replace(',', "")
            } else {
                number.replace(',', ".")
            };
            match number.parse::<f64>() {
                Ok(n) if n.is_finite() => number,
                _ => return Err(Error::invalid(format!("{label} should be a number."))),
            }
        }
        FieldKind::Date => NaiveDate::parse_from_str(&value, "%Y-%m-%d")
            .map(|d| d.format("%Y-%m-%d").to_string())
            .map_err(|_| Error::invalid(format!("{label} should be a date like 2024-02-12.")))?,
        FieldKind::Link => {
            let link = if value.contains("://") {
                value
            } else {
                format!("https://{value}")
            };
            let lower = link.to_ascii_lowercase();
            let web = lower.starts_with("http://") || lower.starts_with("https://");
            if !web || link.chars().any(char::is_whitespace) || link.len() > 2000 {
                return Err(Error::invalid(format!("{label} should be a web address.")));
            }
            link
        }
    };
    Ok(Some(ItemField {
        label,
        kind: field.kind,
        value,
    }))
}

fn date(value: Option<String>, what: &str) -> Result<Option<String>> {
    match clean(value) {
        None => Ok(None),
        Some(value) => NaiveDate::parse_from_str(&value, "%Y-%m-%d")
            .map(|d| Some(d.format("%Y-%m-%d").to_string()))
            .map_err(|_| Error::invalid(format!("The {what} should look like 2024-02-12."))),
    }
}

pub(crate) fn insert_item(
    conn: &Connection,
    index: &PlaceIndex,
    item: &CleanItem,
    id: &str,
    created_at: &str,
) -> Result<()> {
    conn.execute(
        "INSERT INTO items (id, name, place_id, price_cents, currency, purchased_on, purchased_from,
                            serial, warranty_until, notes, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        params![
            id,
            item.name,
            item.place_id,
            item.price_cents,
            item.currency,
            item.purchased_on,
            item.purchased_from,
            item.serial,
            item.warranty_until,
            item.notes,
            created_at
        ],
    )?;
    write_tags(conn, id, &item.tags)?;
    write_fields(conn, id, &item.fields)?;
    search::reindex_item(conn, index, id)
}

pub(crate) fn write_fields(conn: &Connection, item_id: &str, fields: &[ItemField]) -> Result<()> {
    conn.execute("DELETE FROM item_fields WHERE item_id = ?1", [item_id])?;
    let mut stmt = conn.prepare(
        "INSERT INTO item_fields (id, item_id, label, kind, value, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    for (position, field) in fields.iter().enumerate() {
        stmt.execute(params![
            new_id(),
            item_id,
            field.label,
            field.kind.as_str(),
            field.value,
            position as i64
        ])?;
    }
    Ok(())
}

fn fields_of(conn: &Connection, item_id: &str) -> Result<Vec<ItemField>> {
    let mut stmt = conn.prepare(
        "SELECT label, kind, value FROM item_fields WHERE item_id = ?1 ORDER BY position",
    )?;
    let fields = stmt
        .query_map([item_id], |row| {
            let kind: String = row.get(1)?;
            Ok(ItemField {
                label: row.get(0)?,
                kind: FieldKind::parse(&kind).unwrap_or(FieldKind::Text),
                value: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(fields)
}

pub(crate) fn write_tags(conn: &Connection, item_id: &str, tags: &[String]) -> Result<()> {
    conn.execute("DELETE FROM item_tags WHERE item_id = ?1", [item_id])?;
    let mut stmt = conn.prepare("INSERT INTO item_tags (item_id, tag) VALUES (?1, ?2)")?;
    for tag in tags {
        stmt.execute(params![item_id, tag])?;
    }
    Ok(())
}

fn split_tags(joined: Option<String>) -> Vec<String> {
    let mut tags: Vec<String> = joined
        .map(|s| s.split(char::from(31)).map(str::to_string).collect())
        .unwrap_or_default();
    tags.sort_by_key(|t| t.to_lowercase());
    tags
}

/// Names what a file probably is from its name, for the label on the item page.
pub(crate) fn guess_label(file_name: &str) -> Option<String> {
    let name = file_name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| name.contains(w));
    let label = if has(&["receipt", "invoice"]) {
        "Receipt"
    } else if has(&["warrant", "guarantee"]) {
        "Warranty"
    } else if has(&["manual", "instructions"]) {
        "Manual"
    } else {
        return None;
    };
    Some(label.to_string())
}

pub(crate) fn remove_dir(path: &Path) -> Result<()> {
    match fs::remove_dir_all(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::guess_label;

    #[test]
    fn labels_files_by_name() {
        assert_eq!(guess_label("Receipt.pdf").as_deref(), Some("Receipt"));
        assert_eq!(guess_label("invoice-2024.pdf").as_deref(), Some("Receipt"));
        assert_eq!(
            guess_label("Warranty card.jpg").as_deref(),
            Some("Warranty")
        );
        assert_eq!(guess_label("user-manual.pdf").as_deref(), Some("Manual"));
        assert_eq!(guess_label("IMG_2041.jpg"), None);
    }
}
