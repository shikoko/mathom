//! 3D models of furniture and rooms, made with a phone app and dropped on
//! the house.
//!
//! A model file is first copied in to wait while it's looked at ("staged"),
//! with the files it uses beside it, like a glTF's buffers or an OBJ's
//! materials and pictures. Kept, it moves under its piece's own folder next to
//! the light copy the house draws, which the UI makes. Each time a piece gets
//! a model it goes in a new folder, so nothing shows an old copy by mistake.

use std::collections::BTreeSet;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Component, Path, PathBuf};

use rusqlite::{OptionalExtension, Row, params};

use crate::store::{new_id, now};
use crate::types::{ModelFacts, PlaceKind, PlaceModel, Point, StagedModel};
use crate::{Error, Result, Store};

pub(crate) const MODELS_DIR: &str = "models";
/// Where models wait while they're looked at, inside the models folder.
const INCOMING: &str = "incoming";
const ORIGINAL: &str = "original";
const LIGHT: &str = "light.glb";

/// The model files MATHOM reads, by extension.
pub const MODEL_TYPES: &[&str] = &["glb", "gltf", "obj", "usdz", "usd", "usda", "usdc"];

/// Bigger than this, it's not a model of one piece of furniture.
const MOST_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// The light copy is made small; one bigger than this didn't come from MATHOM.
const MOST_LIGHT: usize = 64 * 1024 * 1024;
/// Nothing in a home is bigger than this, in metres.
const MOST_METRES: f64 = 100.0;
/// Most corners a room model's outline has.
const MOST_CORNERS: usize = 256;

const COLUMNS: &str = "place_id, file_name, original, light, size, light_size, triangles,
     light_triangles, width, depth, height, turn, updated_at, outline, ceiling, at_x, at_y";

impl Store {
    /// Where models are kept.
    pub fn models_dir(&self) -> PathBuf {
        self.data_dir().join(MODELS_DIR)
    }

    /// Every piece's model.
    pub fn models(&self) -> Result<Vec<PlaceModel>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM place_models ORDER BY place_id"
        ))?;
        let rows = stmt.query_map([], |row| self.model_row(row))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// One piece's model, if it has one.
    pub fn place_model(&self, place_id: &str) -> Result<Option<PlaceModel>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM place_models WHERE place_id = ?1"),
                [place_id],
                |row| self.model_row(row),
            )
            .optional()?)
    }

    fn model_row(&self, row: &Row) -> rusqlite::Result<PlaceModel> {
        let original: String = row.get(2)?;
        let light: String = row.get(3)?;
        Ok(PlaceModel {
            place_id: row.get(0)?,
            file_name: row.get(1)?,
            original: self.resolve_string(&original),
            light: self.resolve_string(&light),
            size: row.get(4)?,
            light_size: row.get(5)?,
            triangles: row.get(6)?,
            light_triangles: row.get(7)?,
            width: row.get(8)?,
            depth: row.get(9)?,
            height: row.get(10)?,
            turn: row.get(11)?,
            updated_at: row.get(12)?,
            outline: row
                .get::<_, Option<String>>(13)?
                .and_then(|json| serde_json::from_str::<Vec<[f64; 2]>>(&json).ok())
                .map(|pairs| pairs.into_iter().map(|[x, y]| Point { x, y }).collect()),
            ceiling: row.get(14)?,
            at: match (
                row.get::<_, Option<f64>>(15)?,
                row.get::<_, Option<f64>>(16)?,
            ) {
                (Some(x), Some(y)) => Some(Point { x, y }),
                _ => None,
            },
        })
    }

    /// Copies a model file in to be looked at, with the files it uses that sit
    /// beside it. Nothing is kept until [`Store::keep_model`].
    pub fn stage_model(&self, source: &Path) -> Result<StagedModel> {
        let file_name = source
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| Error::invalid("That file's name can't be read."))?
            .to_string();
        let kind = extension(&file_name);
        if !MODEL_TYPES.contains(&kind.as_str()) {
            return Err(Error::invalid(format!(
                "{file_name} isn't a 3D scan. Export the scan as GLB, glTF, OBJ or USDZ."
            )));
        }
        let meta = fs::metadata(source)
            .map_err(|_| Error::invalid(format!("Couldn't find {file_name}.")))?;
        if !meta.is_file() {
            return Err(Error::invalid(format!("{file_name} isn't a file.")));
        }
        if meta.len() > MOST_BYTES {
            return Err(Error::invalid(format!(
                "{file_name} is too big to be a scan of one piece."
            )));
        }
        let uses = match kind.as_str() {
            "gltf" => gltf_uses(source)?,
            "obj" => obj_uses(source),
            _ => Vec::new(),
        };

        let id = new_id();
        let dir = self.models_dir().join(INCOMING).join(&id);
        fs::create_dir_all(&dir)?;
        let copied = (|| {
            let mut size = fs::copy(source, dir.join(&file_name))?;
            let beside = source.parent().unwrap_or(Path::new(""));
            for used in uses {
                let from = beside.join(&used.path);
                if !from.is_file() {
                    if used.needed {
                        return Err(Error::invalid(format!(
                            "{file_name} needs {} beside it. Put them in the same folder, or export the scan as GLB.",
                            used.path.display()
                        )));
                    }
                    continue;
                }
                let to = dir.join(&used.path);
                if let Some(parent) = to.parent() {
                    fs::create_dir_all(parent)?;
                }
                size += fs::copy(&from, &to)?;
            }
            Ok(size)
        })();
        match copied {
            Ok(size) => Ok(StagedModel {
                id,
                path: dir.join(&file_name).to_string_lossy().into_owned(),
                file_name,
                size: size as i64,
            }),
            Err(error) => {
                let _ = fs::remove_dir_all(&dir);
                Err(error)
            }
        }
    }

    /// Lets go of a model that was looked at and not kept.
    pub fn discard_staged_model(&self, id: &str) -> Result<()> {
        check_id(id)?;
        let dir = self.models_dir().join(INCOMING).join(id);
        if dir.exists() {
            fs::remove_dir_all(dir)?;
        }
        Ok(())
    }

    /// Clears models left waiting when MATHOM last closed.
    pub fn clear_staged_models(&self) -> Result<()> {
        let dir = self.models_dir().join(INCOMING);
        if dir.exists() {
            fs::remove_dir_all(dir)?;
        }
        Ok(())
    }

    /// Keeps a staged model as a piece's or a room's, with the light copy the
    /// house draws. A model it had before goes; a room's new model waits to be
    /// put on the plan ([`Store::set_model_place`]).
    pub fn keep_model(
        &mut self,
        staged: &str,
        place_id: &str,
        light: &[u8],
        facts: ModelFacts,
    ) -> Result<PlaceModel> {
        check_id(staged)?;
        let index = self.place_index()?;
        let row = index.get(place_id).ok_or(Error::NotFound("place"))?;
        let room = match row.kind {
            PlaceKind::Furniture => false,
            PlaceKind::Room => true,
            _ => return Err(Error::invalid("Scans go on furniture and rooms.")),
        };
        // A room's model says where its walls are and how high its ceiling.
        let (outline, ceiling) = if room {
            let outline = facts.outline.as_deref().unwrap_or_default();
            if outline.len() < 3
                || outline.len() > MOST_CORNERS
                || outline.iter().any(|p| {
                    !(p.x.is_finite() && p.y.is_finite())
                        || p.x.abs() > MOST_METRES
                        || p.y.abs() > MOST_METRES
                })
            {
                return Err(Error::invalid(
                    "MATHOM couldn't find the room's walls in that scan.",
                ));
            }
            if facts
                .ceiling
                .is_some_and(|c| !c.is_finite() || c <= 0.0 || c > MOST_METRES)
            {
                return Err(Error::invalid("That scan's size doesn't look right."));
            }
            let pairs: Vec<[f64; 2]> = outline.iter().map(|p| [p.x, p.y]).collect();
            (Some(serde_json::to_string(&pairs)?), facts.ceiling)
        } else {
            (None, None)
        };
        if light.len() < 12 || &light[..4] != b"glTF" || light.len() > MOST_LIGHT {
            return Err(Error::invalid(
                "The scan's light copy didn't come out right. Try it again.",
            ));
        }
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
        let folder = self.models_dir().join(place_id).join(&version);
        fs::create_dir_all(&folder)?;
        let moved = (|| {
            fs::rename(&incoming, folder.join(ORIGINAL))?;
            fs::write(folder.join(LIGHT), light)?;
            let at = now();
            let base = format!("{MODELS_DIR}/{place_id}/{version}");
            self.conn.execute(
                "INSERT INTO place_models (place_id, file_name, original, light, size, light_size,
                     triangles, light_triangles, width, depth, height, turn, created_at, updated_at,
                     outline, ceiling, at_x, at_y)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?12, ?13, ?14, NULL, NULL)
                 ON CONFLICT (place_id) DO UPDATE SET
                     file_name = excluded.file_name, original = excluded.original,
                     light = excluded.light, size = excluded.size,
                     light_size = excluded.light_size, triangles = excluded.triangles,
                     light_triangles = excluded.light_triangles, width = excluded.width,
                     depth = excluded.depth, height = excluded.height, turn = 0,
                     updated_at = excluded.updated_at, outline = excluded.outline,
                     ceiling = excluded.ceiling, at_x = NULL, at_y = NULL",
                params![
                    place_id,
                    file_name,
                    format!("{base}/{ORIGINAL}/{file_name}"),
                    format!("{base}/{LIGHT}"),
                    size as i64,
                    light.len() as i64,
                    facts.triangles,
                    facts.light_triangles,
                    facts.width,
                    facts.depth,
                    facts.height,
                    at,
                    outline,
                    ceiling,
                ],
            )?;
            Ok::<_, Error>(())
        })();
        if let Err(error) = moved {
            let _ = fs::remove_dir_all(&folder);
            return Err(error);
        }
        // The model it had before.
        if let Ok(entries) = fs::read_dir(self.models_dir().join(place_id)) {
            for entry in entries.flatten() {
                if entry.file_name() != version.as_str() {
                    let _ = fs::remove_dir_all(entry.path());
                }
            }
        }
        self.place_model(place_id)?.ok_or(Error::NotFound("scan"))
    }

    /// Turns a piece's model where it stands (radians).
    pub fn turn_model(&mut self, place_id: &str, turn: f64) -> Result<PlaceModel> {
        if !turn.is_finite() {
            return Err(Error::invalid("That isn't a turn."));
        }
        let changed = self.conn.execute(
            "UPDATE place_models SET turn = ?2, updated_at = ?3 WHERE place_id = ?1",
            params![place_id, turn.rem_euclid(std::f64::consts::TAU), now()],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("scan"));
        }
        self.place_model(place_id)?.ok_or(Error::NotFound("scan"))
    }

    /// Puts a room's model on the plan: its middle at `at` (plan units),
    /// turned `turn` (radians).
    pub fn set_model_place(&mut self, place_id: &str, at: Point, turn: f64) -> Result<PlaceModel> {
        if ![at.x, at.y, turn].iter().all(|v| v.is_finite()) || at.x.abs() > 1e6 || at.y.abs() > 1e6
        {
            return Err(Error::invalid("That isn't a place on the plan."));
        }
        let index = self.place_index()?;
        let row = index.get(place_id).ok_or(Error::NotFound("place"))?;
        if row.kind != PlaceKind::Room {
            return Err(Error::invalid("Only a room's scan goes on the plan."));
        }
        let changed = self.conn.execute(
            "UPDATE place_models SET at_x = ?2, at_y = ?3, turn = ?4, updated_at = ?5 WHERE place_id = ?1",
            params![place_id, at.x, at.y, turn.rem_euclid(std::f64::consts::TAU), now()],
        )?;
        if changed == 0 {
            return Err(Error::NotFound("scan"));
        }
        self.place_model(place_id)?.ok_or(Error::NotFound("scan"))
    }

    /// Takes a model away; a piece goes back to being drawn as a block, a
    /// room as drawn.
    pub fn remove_model(&mut self, place_id: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM place_models WHERE place_id = ?1", [place_id])?;
        self.remove_model_files(place_id);
        Ok(())
    }

    /// Deletes a piece's model files, once its row has gone.
    pub(crate) fn remove_model_files(&self, place_id: &str) {
        if check_id(place_id).is_ok() {
            let _ = fs::remove_dir_all(self.models_dir().join(place_id));
        }
    }
}

/// A file a model uses, by its path from the model's folder.
struct Used {
    path: PathBuf,
    /// Without it the model can't be read at all.
    needed: bool,
}

fn extension(name: &str) -> String {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

/// Ids name folders, so only ids MATHOM made are let through.
fn check_id(id: &str) -> Result<()> {
    if id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(())
    } else {
        Err(Error::NotFound("scan"))
    }
}

/// A path written inside a model file, if it's one beside it or below; never
/// one that climbs out of the model's folder or starts somewhere else.
fn beside(written: &str) -> Option<PathBuf> {
    let written = percent_decoded(written.trim()).replace('\\', "/");
    let path = PathBuf::from(&written);
    let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
    (plain && !written.is_empty() && !written.contains(':')).then_some(path)
}

/// `%20` and the like in a glTF's addresses, as the characters they stand for.
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let hex = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2]))
        {
            out.push(hi * 16 + lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A glTF's buffers (needed) and pictures (it can do without).
fn gltf_uses(source: &Path) -> Result<Vec<Used>> {
    let text = fs::read(source)?;
    let json: serde_json::Value = serde_json::from_slice(&text)
        .map_err(|_| Error::invalid("That glTF file can't be read."))?;
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    for (list, needed) in [("buffers", true), ("images", false)] {
        for entry in json[list].as_array().into_iter().flatten() {
            let Some(uri) = entry["uri"].as_str() else {
                continue;
            };
            if uri.starts_with("data:") {
                continue;
            }
            if let Some(path) = beside(uri)
                && seen.insert(path.clone())
            {
                out.push(Used { path, needed });
            }
        }
    }
    Ok(out)
}

/// An OBJ's material files and the pictures they use. Without them it's
/// still a shape, only grey.
fn obj_uses(source: &Path) -> Vec<Used> {
    let beside_obj = source.parent().unwrap_or(Path::new(""));
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    let mut add = |path: PathBuf, out: &mut Vec<Used>| {
        if seen.insert(path.clone()) {
            out.push(Used {
                path,
                needed: false,
            });
        }
    };
    let Ok(file) = fs::File::open(source) else {
        return out;
    };
    let mut materials = Vec::new();
    for line in BufReader::new(file).split(b'\n').map_while(|l| l.ok()) {
        let Some(rest) = line.strip_prefix(b"mtllib") else {
            continue;
        };
        let rest = String::from_utf8_lossy(rest);
        let rest = rest.trim();
        // Usually one name, which may have spaces in it; a line can list several.
        let names: Vec<&str> = if rest.matches(".mtl").count() <= 1 {
            vec![rest]
        } else {
            rest.split_whitespace().collect()
        };
        for name in names {
            if let Some(path) = beside(name) {
                materials.push(path.clone());
                add(path, &mut out);
            }
        }
    }
    for material in materials {
        let Ok(text) = fs::read(beside_obj.join(&material)) else {
            continue;
        };
        let folder = material.parent().map(Path::to_path_buf).unwrap_or_default();
        for line in String::from_utf8_lossy(&text).lines() {
            let line = line.trim();
            let keyword = line
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            if !(keyword.starts_with("map_")
                || matches!(keyword.as_str(), "bump" | "disp" | "decal" | "norm"))
            {
                continue;
            }
            // The picture comes last, after any options.
            let Some(name) = line.split_whitespace().last() else {
                continue;
            };
            if let Some(path) = beside(name) {
                add(folder.join(path), &mut out);
            }
        }
    }
    out
}

/// The model file in a staged folder (the rest are files it uses).
fn main_file(dir: &Path) -> Option<String> {
    fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let name = entry.file_name().into_string().ok()?;
        (entry.path().is_file() && MODEL_TYPES.contains(&extension(&name).as_str())).then_some(name)
    })
}

fn folder_size(dir: &Path) -> Result<u64> {
    let mut size = 0;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        size += if meta.is_dir() {
            folder_size(&entry.path())?
        } else {
            meta.len()
        };
    }
    Ok(size)
}
