//! 3D models of items, shown turning on their own page: a mesh, or a
//! Gaussian splat. A file comes in the same way as a piece's
//! ([`Store::stage_model`]) and is kept under `models/items/<item id>/`.

use std::fs;

use rusqlite::{OptionalExtension, Row, params};

use crate::items::remove_dir;
use crate::model_files::{check_id, check_light, folder_size, light_name, main_file};
use crate::model_types::{ItemModel, ModelFacts, ModelKind};
use crate::models::{INCOMING, MODELS_DIR, MOST_METRES, ORIGINAL};
use crate::store::{new_id, now};
use crate::{Error, Result, Store};

/// Items' models, inside the models folder.
const ITEMS: &str = "items";

const COLUMNS: &str = "item_id, kind, file_name, original, light, size, light_size, triangles,
     light_triangles, width, depth, height, updated_at";

impl Store {
    /// An item's model, if it has one.
    pub fn item_model(&self, item_id: &str) -> Result<Option<ItemModel>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM item_models WHERE item_id = ?1"),
                [item_id],
                |row| self.item_model_row(row),
            )
            .optional()?)
    }

    fn item_model_row(&self, row: &Row) -> rusqlite::Result<ItemModel> {
        Ok(ItemModel {
            item_id: row.get(0)?,
            kind: ModelKind::from_str(&row.get::<_, String>(1)?),
            file_name: row.get(2)?,
            original: self.resolve_string(&row.get::<_, String>(3)?),
            light: self.resolve_string(&row.get::<_, String>(4)?),
            size: row.get(5)?,
            light_size: row.get(6)?,
            triangles: row.get(7)?,
            light_triangles: row.get(8)?,
            width: row.get(9)?,
            depth: row.get(10)?,
            height: row.get(11)?,
            updated_at: row.get(12)?,
        })
    }

    /// Keeps a staged model as an item's, with the light copy its page
    /// shows. A model it had before goes.
    pub fn keep_item_model(
        &mut self,
        staged: &str,
        item_id: &str,
        light: &[u8],
        facts: ModelFacts,
    ) -> Result<ItemModel> {
        check_id(staged)?;
        check_id(item_id).map_err(|_| Error::NotFound("item"))?;
        let found: Option<String> = self
            .conn
            .query_row("SELECT id FROM items WHERE id = ?1", [item_id], |r| {
                r.get(0)
            })
            .optional()?;
        if found.is_none() {
            return Err(Error::NotFound("item"));
        }
        let kind = facts.kind.unwrap_or_default();
        check_light(light, kind)?;
        let sizes = [facts.width, facts.depth, facts.height];
        if sizes
            .iter()
            .any(|s| !s.is_finite() || *s <= 0.0 || *s > MOST_METRES)
            || facts.triangles < 0
            || facts.light_triangles < 0
        {
            return Err(Error::invalid("That scan's size doesn't look right."));
        }
        let incoming = self.models_dir().join(INCOMING).join(staged);
        let file_name = main_file(&incoming).ok_or(Error::NotFound("scan"))?;
        let size = folder_size(&incoming)?;

        let version = new_id();
        let home = self.models_dir().join(ITEMS).join(item_id);
        let folder = home.join(&version);
        fs::create_dir_all(&folder)?;
        let moved = (|| {
            fs::rename(&incoming, folder.join(ORIGINAL))?;
            fs::write(folder.join(light_name(kind)), light)?;
            let at = now();
            let base = format!("{MODELS_DIR}/{ITEMS}/{item_id}/{version}");
            self.conn.execute(
                "INSERT INTO item_models (item_id, kind, file_name, original, light, size,
                     light_size, triangles, light_triangles, width, depth, height,
                     created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)
                 ON CONFLICT (item_id) DO UPDATE SET
                     kind = excluded.kind, file_name = excluded.file_name,
                     original = excluded.original, light = excluded.light,
                     size = excluded.size, light_size = excluded.light_size,
                     triangles = excluded.triangles,
                     light_triangles = excluded.light_triangles, width = excluded.width,
                     depth = excluded.depth, height = excluded.height,
                     updated_at = excluded.updated_at",
                params![
                    item_id,
                    kind.as_str(),
                    file_name,
                    format!("{base}/{ORIGINAL}/{file_name}"),
                    format!("{base}/{}", light_name(kind)),
                    size as i64,
                    light.len() as i64,
                    facts.triangles,
                    facts.light_triangles,
                    facts.width,
                    facts.depth,
                    facts.height,
                    at,
                ],
            )?;
            Ok::<_, Error>(())
        })();
        if let Err(error) = moved {
            let _ = fs::remove_dir_all(&folder);
            return Err(error);
        }
        // The model it had before.
        if let Ok(entries) = fs::read_dir(&home) {
            for entry in entries.flatten() {
                if entry.file_name() != version.as_str() {
                    let _ = fs::remove_dir_all(entry.path());
                }
            }
        }
        self.item_model(item_id)?.ok_or(Error::NotFound("scan"))
    }

    /// Takes an item's model away.
    pub fn remove_item_model(&mut self, item_id: &str) -> Result<()> {
        check_id(item_id).map_err(|_| Error::NotFound("item"))?;
        self.conn
            .execute("DELETE FROM item_models WHERE item_id = ?1", [item_id])?;
        let _ = fs::remove_dir_all(self.models_dir().join(ITEMS).join(item_id));
        Ok(())
    }

    /// Takes away the files an item leaves in the library as it moves into
    /// the vault: its own, and its model's (the vault keeps no scans).
    pub(crate) fn remove_item_files(&self, item_id: &str) -> Result<()> {
        remove_dir(&self.files_dir().join(item_id))?;
        let _ = fs::remove_dir_all(self.models_dir().join(ITEMS).join(item_id));
        Ok(())
    }

    /// Deletes the files of items' models that are no longer kept: an item
    /// deleted, or moved into the vault (which keeps no scans).
    pub fn sweep_item_models(&self) {
        let Ok(entries) = fs::read_dir(self.models_dir().join(ITEMS)) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let kept = check_id(&name).is_ok()
                && self
                    .conn
                    .query_row(
                        "SELECT 1 FROM item_models WHERE item_id = ?1",
                        [&name],
                        |_| Ok(()),
                    )
                    .optional()
                    .is_ok_and(|row| row.is_some());
            if !kept {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}
