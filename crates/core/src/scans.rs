//! The inbox: photos the assistant has looked at and the things it found on
//! them. Nothing becomes an item until someone has checked it.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use rusqlite::{OptionalExtension, params};

use crate::items::{insert_item, validate};
use chrono::NaiveDate;

use crate::picture;
use crate::store::{FILES_DIR, clean, new_id, now};
use crate::types::{
    Detail, FieldKind, Found, ItemField, ItemInput, PhotoBox, PlaceKind, PlacePath, Scan, ScanKind,
    ScanState, Suggestion, SuggestionInput,
};
use crate::{Error, Result, Store};

pub(crate) const SCANS_DIR: &str = "scans";

/// Where a new scan's photo is copied to.
#[derive(Debug, Clone)]
pub struct ScanTarget {
    pub id: String,
    relative: String,
    pub path: PathBuf,
}

/// Details with these labels fill in the item's serial number.
const SERIAL_LABELS: &[&str] = &["serial", "serial number", "serial no", "s/n"];

impl Store {
    /// Where scanned photos wait.
    pub fn scans_dir(&self) -> PathBuf {
        self.data_dir().join(SCANS_DIR)
    }

    /// Copies a photo into the inbox, upright and smaller, and starts a scan
    /// of it. The assistant itself runs in the shell.
    pub fn create_scan(&mut self, source: &Path) -> Result<Scan> {
        let target = self.scan_target();
        let size = picture::keep(source, &target.path)?;
        let file_name = source
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Photo".to_string());
        self.insert_scan(&target, &file_name, size)
            .inspect_err(|_| {
                let _ = fs::remove_file(&target.path);
            })
    }

    /// Where a new scan's photo goes. The shell makes the copy there with
    /// [`picture::keep`] without holding the library, then calls
    /// [`Store::insert_scan`].
    pub fn scan_target(&self) -> ScanTarget {
        let id = new_id();
        let relative = format!("{SCANS_DIR}/{id}.jpg");
        ScanTarget {
            path: self.resolve(&relative),
            id,
            relative,
        }
    }

    /// Starts a scan of a photo already copied to its target.
    pub fn insert_scan(
        &mut self,
        target: &ScanTarget,
        file_name: &str,
        (width, height): (u32, u32),
    ) -> Result<Scan> {
        let now = now();
        self.conn.execute(
            "INSERT INTO scans (id, file_name, path, width, height, state, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'scanning', ?6, ?6)",
            params![target.id, file_name, target.relative, width, height, now],
        )?;
        self.scan(&target.id)
    }

    /// The kept copy of a scanned photo.
    pub fn scan_photo(&self, id: &str) -> Result<PathBuf> {
        let path: String = self
            .conn
            .query_row("SELECT path FROM scans WHERE id = ?1", [id], |r| r.get(0))
            .optional()?
            .ok_or(Error::NotFound("scan"))?;
        Ok(self.resolve(&path))
    }

    /// Saves what the assistant found, replacing anything from an earlier try.
    pub fn finish_scan(&mut self, id: &str, found: Found) -> Result<Scan> {
        let index = self.place_index()?;
        let tx = self.conn.transaction()?;
        let bought_on =
            clean(found.bought_on).filter(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok());
        let changed = tx.execute(
            "UPDATE scans SET state = 'done', error = NULL, title = ?2, model = ?3, millis = ?4,
                updated_at = ?5, kind = ?6, shop = ?7, bought_on = ?8
             WHERE id = ?1",
            params![
                id,
                clean(found.title).map(|t| cut(&t, 120)),
                found.model,
                found.millis,
                now(),
                found.kind.as_str(),
                clean(found.shop).map(|t| cut(&t, 120)),
                bought_on
            ],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("scan"));
        }
        tx.execute("DELETE FROM suggestions WHERE scan_id = ?1", [id])?;
        let mut position = 0;
        for thing in found.things {
            let Some(name) = clean(Some(thing.name)).map(|n| cut(&n, 200)) else {
                continue;
            };
            let place_id = thing.place_id.filter(|p| index.get(p).is_some());
            let b = thing.photo_box;
            tx.execute(
                "INSERT INTO suggestions (id, scan_id, position, name, box_x, box_y, box_w, box_h,
                    details, price_cents, price_seen, tag, place_id, place_why, sure, ask, leave_out)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
                params![
                    new_id(),
                    id,
                    position,
                    name,
                    b.map(|b| b.x),
                    b.map(|b| b.y),
                    b.map(|b| b.w),
                    b.map(|b| b.h),
                    serde_json::to_string(&clean_details(thing.details))?,
                    thing.price_cents.filter(|p| *p > 0),
                    thing.price_seen,
                    clean(thing.tag).map(|t| cut(&t, 40)),
                    place_id,
                    clean(thing.place_why).map(|t| cut(&t, 200)),
                    thing.sure.clamp(1, 3),
                    clean(thing.ask).map(|t| cut(&t, 300)),
                    thing.leave_out,
                ],
            )?;
            position += 1;
        }
        tx.commit()?;
        self.scan(id)
    }

    /// Records why a scan didn't work, so it can be tried again.
    pub fn fail_scan(&mut self, id: &str, error: &str) -> Result<Scan> {
        let changed = self.conn.execute(
            "UPDATE scans SET state = 'failed', error = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, error, now()],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("scan"));
        }
        self.scan(id)
    }

    /// Marks a scan as being looked at again.
    pub fn restart_scan(&mut self, id: &str) -> Result<Scan> {
        let changed = self.conn.execute(
            "UPDATE scans SET state = 'scanning', error = NULL, updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("scan"));
        }
        self.scan(id)
    }

    /// Scans that were still running when MATHOM last closed can't finish;
    /// they wait to be tried again.
    pub fn stop_unfinished_scans(&mut self) -> Result<()> {
        self.conn.execute(
            "UPDATE scans SET state = 'failed', error = ?1, updated_at = ?2 WHERE state = 'scanning'",
            params!["MATHOM closed before this scan finished.", now()],
        )?;
        Ok(())
    }

    /// Everything in the inbox, oldest first.
    pub fn scans(&self) -> Result<Vec<Scan>> {
        let ids: Vec<String> = self
            .conn
            .prepare("SELECT id FROM scans ORDER BY created_at, id")?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        ids.iter().map(|id| self.scan(id)).collect()
    }

    /// How many scans wait in the inbox.
    pub fn inbox_count(&self) -> Result<i64> {
        Ok(self
            .conn
            .query_row("SELECT count(*) FROM scans", [], |r| r.get(0))?)
    }

    pub fn scan(&self, id: &str) -> Result<Scan> {
        let mut scan = self
            .conn
            .query_row(
                "SELECT id, file_name, path, width, height, state, error, title, model, millis,
                        created_at, kind, shop, bought_on
                 FROM scans WHERE id = ?1",
                [id],
                |row| {
                    let path: String = row.get(2)?;
                    let state: String = row.get(5)?;
                    let kind: String = row.get(11)?;
                    Ok(Scan {
                        id: row.get(0)?,
                        file_name: row.get(1)?,
                        photo: self.resolve_string(&path),
                        width: row.get(3)?,
                        height: row.get(4)?,
                        state: ScanState::parse(&state),
                        error: row.get(6)?,
                        title: row.get(7)?,
                        kind: ScanKind::parse(&kind),
                        shop: row.get(12)?,
                        bought_on: row.get(13)?,
                        model: row.get(8)?,
                        millis: row.get(9)?,
                        created_at: row.get(10)?,
                        suggestions: Vec::new(),
                    })
                },
            )
            .optional()?
            .ok_or(Error::NotFound("scan"))?;
        let index = self.place_index()?;
        let currency = self.currency()?;
        let mut stmt = self.conn.prepare(
            "SELECT id, name, box_x, box_y, box_w, box_h, details, price_cents, price_seen, tag,
                    place_id, place_why, sure, ask, leave_out
             FROM suggestions WHERE scan_id = ?1 ORDER BY position",
        )?;
        scan.suggestions = stmt
            .query_map([id], |row| {
                let photo_box = match (row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?) {
                    (Some(x), Some(y), Some(w), Some(h)) => Some(PhotoBox { x, y, w, h }),
                    _ => None,
                };
                let details: String = row.get(6)?;
                let place_id: Option<String> = row.get(10)?;
                Ok(Suggestion {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    photo_box,
                    details: serde_json::from_str(&details).unwrap_or_default(),
                    price_cents: row.get(7)?,
                    price_seen: row.get(8)?,
                    currency: currency.clone(),
                    tag: row.get(9)?,
                    place_path: place_id
                        .as_deref()
                        .map(|p| index.path(p))
                        .unwrap_or_default(),
                    place_id,
                    place_why: row.get(11)?,
                    sure: row.get(12)?,
                    ask: row.get(13)?,
                    leave_out: row.get(14)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(scan)
    }

    /// Changes a suggestion before it's added: its name, place, price or
    /// details. Returns its scan.
    pub fn edit_suggestion(&mut self, id: &str, input: SuggestionInput) -> Result<Scan> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err(Error::invalid("Give it a name."));
        }
        if name.chars().count() > 200 {
            return Err(Error::invalid("That name is too long."));
        }
        let place_id = clean(input.place_id);
        if let Some(place) = place_id.as_deref()
            && self.place_index()?.get(place).is_none()
        {
            return Err(Error::NotFound("place"));
        }
        if input.price_cents.is_some_and(|p| p < 0) {
            return Err(Error::invalid("The price can't be negative."));
        }
        let scan_id: String = self
            .conn
            .query_row("SELECT scan_id FROM suggestions WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?
            .ok_or(Error::NotFound("suggestion"))?;
        // A place picked by hand needs no reason; one the assistant picked keeps its own.
        self.conn.execute(
            "UPDATE suggestions SET name = ?2, place_id = ?3, price_cents = ?4, details = ?5,
                place_why = CASE WHEN place_id IS ?3 THEN place_why ELSE NULL END,
                price_seen = CASE WHEN price_cents IS ?4 THEN price_seen ELSE 1 END
             WHERE id = ?1",
            params![
                id,
                name,
                place_id,
                input.price_cents,
                serde_json::to_string(&clean_details(input.details))?
            ],
        )?;
        self.scan(&scan_id)
    }

    /// Adds the ticked suggestions as items, each with its part of the photo
    /// as its photo, and takes the scan out of the inbox. Returns the new
    /// items' ids.
    pub fn settle_scan(&mut self, id: &str, add: &[String]) -> Result<Vec<String>> {
        let scan = self.scan(id)?;
        if scan.state != ScanState::Done && !add.is_empty() {
            return Err(Error::invalid("This photo hasn't been scanned yet."));
        }
        let picked: Vec<&Suggestion> = scan
            .suggestions
            .iter()
            .filter(|s| add.contains(&s.id))
            .collect();
        if picked.len() != add.len() {
            return Err(Error::NotFound("suggestion"));
        }
        // A receipt is kept whole on each item, as its proof of purchase;
        // things each get their own part of the photo.
        let receipt = scan.kind == ScanKind::Receipt;
        let (whole, photo) = match (picked.is_empty(), receipt) {
            (true, _) => (None, None),
            (false, true) => (Some(fs::read(&scan.photo)?), None),
            (false, false) => (
                None,
                Some(picture::load(Path::new(&scan.photo), picture::KEEP_EDGE)?),
            ),
        };

        let index = self.place_index()?;
        let files = self.files_dir();
        let mut written: Vec<PathBuf> = Vec::new();
        let result = (|| -> Result<Vec<String>> {
            let tx = self.conn.transaction()?;
            let mut ids = Vec::new();
            for suggestion in &picked {
                let item = validate(item_input(suggestion, &scan), &index)?;
                let item_id = new_id();
                let created_at = now();
                insert_item(&tx, &index, &item, &item_id, &created_at)?;
                let attached = match (&whole, &photo) {
                    (Some(bytes), _) => Some((bytes.clone(), "file", Some("Receipt"))),
                    (None, Some(photo)) => Some((
                        picture::jpeg(&picture::crop(photo, suggestion.photo_box), 88)?,
                        "photo",
                        None,
                    )),
                    (None, None) => None,
                };
                if let Some((bytes, kind, label)) = attached {
                    let attachment = new_id();
                    let relative = format!("{FILES_DIR}/{item_id}/{attachment}.jpg");
                    let dir = files.join(&item_id);
                    fs::create_dir_all(&dir)?;
                    written.push(dir.clone());
                    fs::write(dir.join(format!("{attachment}.jpg")), &bytes)?;
                    tx.execute(
                        "INSERT INTO attachments (id, item_id, kind, label, file_name, path, mime,
                            size, position, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'image/jpeg', ?7, 0, ?8)",
                        params![
                            attachment,
                            item_id,
                            kind,
                            label,
                            jpeg_name(&scan.file_name),
                            relative,
                            bytes.len() as i64,
                            created_at
                        ],
                    )?;
                }
                ids.push(item_id);
            }
            tx.execute("DELETE FROM scans WHERE id = ?1", [id])?;
            tx.commit()?;
            Ok(ids)
        })();
        match result {
            Ok(ids) => {
                remove_file(Path::new(&scan.photo))?;
                Ok(ids)
            }
            Err(error) => {
                for dir in written {
                    let _ = fs::remove_dir_all(dir);
                }
                Err(error)
            }
        }
    }

    /// Takes a scan out of the inbox without adding anything.
    pub fn delete_scan(&mut self, id: &str) -> Result<()> {
        let photo = self.scan_photo(id)?;
        self.conn.execute("DELETE FROM scans WHERE id = ?1", [id])?;
        remove_file(&photo)
    }

    /// Every room, piece of furniture and container, with where it is, for
    /// the assistant to pick from.
    pub fn place_paths(&self) -> Result<Vec<PlacePath>> {
        let index = self.place_index()?;
        Ok(index
            .tree_order()
            .into_iter()
            .filter_map(|id| {
                let row = index.get(&id)?;
                if matches!(row.kind, PlaceKind::Home | PlaceKind::Level) {
                    return None;
                }
                let path = index
                    .path(&id)
                    .into_iter()
                    .filter(|c| c.kind != PlaceKind::Home)
                    .map(|c| c.name)
                    .collect::<Vec<_>>()
                    .join(" › ");
                Some(PlacePath {
                    id,
                    kind: row.kind,
                    path,
                })
            })
            .collect())
    }
}

/// What an item made from a suggestion holds. A serial number goes in its
/// own field; other details become fields of their own.
fn item_input(s: &Suggestion, scan: &Scan) -> ItemInput {
    let mut serial = None;
    let mut fields = Vec::new();
    for detail in &s.details {
        let label = detail.label.trim();
        if serial.is_none() && SERIAL_LABELS.contains(&label.to_lowercase().as_str()) {
            serial = Some(detail.value.clone());
        } else {
            fields.push(ItemField {
                label: cut(label, 60),
                kind: FieldKind::Text,
                value: detail.value.clone(),
            });
        }
    }
    let receipt = scan.kind == ScanKind::Receipt;
    ItemInput {
        name: s.name.clone(),
        place_id: s.place_id.clone(),
        price_cents: s.price_cents,
        currency: s.price_cents.map(|_| s.currency.clone()),
        purchased_on: scan.bought_on.clone().filter(|_| receipt),
        purchased_from: scan.shop.clone().filter(|_| receipt),
        serial,
        tags: s.tag.iter().cloned().collect(),
        fields,
        ..Default::default()
    }
}

/// Drops empty details and keeps the rest a sensible size.
fn clean_details(details: Vec<Detail>) -> Vec<Detail> {
    details
        .into_iter()
        .filter_map(|d| {
            let label = cut(d.label.trim(), 60);
            let value = cut(d.value.trim(), 500);
            (!label.is_empty() && !value.is_empty()).then_some(Detail {
                label,
                value,
                seen: d.seen,
            })
        })
        .take(20)
        .collect()
}

/// The scanned file's name with the `.jpg` it's saved as, since the copy
/// kept is always a JPEG: "IMG_0412.png" becomes "IMG_0412.jpg".
fn jpeg_name(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Photo".to_string());
    format!("{stem}.jpg")
}

fn cut(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn remove_file(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}
