use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};

use crate::types::{Crumb, PlaceKind, Point, Rect};
use crate::{Error, Result, backup, db};

pub(crate) const DB_FILE: &str = "mathom.db";
pub(crate) const FILES_DIR: &str = "files";
pub(crate) const DEFAULT_CURRENCY: &str = "EUR";

/// An open Mathom library: the database plus the folder that holds photos and
/// files. One per data folder.
pub struct Store {
    pub(crate) conn: Connection,
    data_dir: PathBuf,
}

impl Store {
    /// Opens the library in `data_dir`, creating it and bringing the schema up
    /// to date if needed. A library made by an older MATHOM is copied into
    /// the backups folder first. A fresh library starts with one empty home.
    pub fn open(data_dir: impl AsRef<Path>) -> Result<Self> {
        let data_dir = data_dir.as_ref().to_path_buf();
        fs::create_dir_all(data_dir.join(FILES_DIR))?;
        let mut conn = Connection::open(data_dir.join(DB_FILE))?;
        db::configure(&conn)?;
        let version = db::version(&conn)?;
        if db::is_older(version) {
            backup::before_update(&conn, &data_dir, version)?;
        }
        db::migrate(&mut conn)?;
        let store = Store { conn, data_dir };
        store.ensure_home()?;
        Ok(store)
    }

    /// A store over a connection that's already set up, like the vault's
    /// in-memory copy.
    pub(crate) fn from_parts(conn: Connection, data_dir: PathBuf) -> Self {
        Store { conn, data_dir }
    }

    /// Opens an existing library only to read it, for programs beside the
    /// app such as the server AI apps talk to. It creates nothing and can't
    /// change anything, so it needs a library MATHOM has already made, at
    /// the version this build knows.
    pub fn open_read_only(data_dir: impl AsRef<Path>) -> Result<Self> {
        let data_dir = data_dir.as_ref().to_path_buf();
        let path = data_dir.join(DB_FILE);
        if !path.is_file() {
            return Err(Error::NoLibrary);
        }
        let conn = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.pragma_update(None, "query_only", true)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        db::check_version(&conn)?;
        Ok(Store { conn, data_dir })
    }

    /// Opens an existing library to change it, for programs beside the app
    /// such as the server AI apps talk to. Like [`Store::open_read_only`], it
    /// never makes or updates a library; that's the app's to do.
    pub fn open_existing(data_dir: impl AsRef<Path>) -> Result<Self> {
        let data_dir = data_dir.as_ref().to_path_buf();
        let path = data_dir.join(DB_FILE);
        if !path.is_file() {
            return Err(Error::NoLibrary);
        }
        let conn = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        db::configure(&conn)?;
        db::check_version(&conn)?;
        Ok(Store { conn, data_dir })
    }

    /// A number that changes whenever another program, like the server AI
    /// apps talk to, has changed the library since it was last asked.
    pub fn data_version(&self) -> Result<i64> {
        Ok(self
            .conn
            .pragma_query_value(None, "data_version", |row| row.get(0))?)
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// Where photos and files are stored.
    pub fn files_dir(&self) -> PathBuf {
        self.data_dir.join(FILES_DIR)
    }

    /// Turns a stored relative path (always with `/`) into a path on disk.
    pub(crate) fn resolve(&self, relative: &str) -> PathBuf {
        relative
            .split('/')
            .fold(self.data_dir.clone(), |path, part| path.join(part))
    }

    /// The same as a string. Files in the vault aren't on disk as they are,
    /// so their paths pass through unchanged for the shell to serve.
    pub(crate) fn resolve_string(&self, relative: &str) -> String {
        if relative.starts_with(crate::vault::VAULT_PATH) {
            return relative.to_string();
        }
        self.resolve(relative).to_string_lossy().into_owned()
    }

    pub fn currency(&self) -> Result<String> {
        let value: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'currency'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(value.unwrap_or_else(|| DEFAULT_CURRENCY.to_string()))
    }

    /// Whether AI apps on this computer may read the library through
    /// `mathom mcp`. Off until it's turned on in Settings.
    pub fn shares_with_ai_apps(&self) -> Result<bool> {
        let value: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'ai_apps'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(value.as_deref() == Some("on"))
    }

    pub fn set_shares_with_ai_apps(&mut self, on: bool) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('ai_apps', ?1)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [if on { "on" } else { "off" }],
        )?;
        Ok(())
    }

    fn ensure_home(&self) -> Result<()> {
        let homes: i64 = self.conn.query_row(
            "SELECT count(*) FROM places WHERE kind = 'home'",
            [],
            |row| row.get(0),
        )?;
        if homes == 0 {
            let now = now();
            self.conn.execute(
                "INSERT INTO places (id, parent_id, kind, name, position, created_at, updated_at)
                 VALUES (?1, NULL, 'home', 'Home', 0, ?2, ?2)",
                params![new_id(), now],
            )?;
        }
        Ok(())
    }

    pub(crate) fn place_index(&self) -> Result<PlaceIndex> {
        PlaceIndex::load(&self.conn)
    }
}

pub(crate) fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

pub(crate) fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Trims a free-text field and turns blank into `None`.
pub(crate) fn clean(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

#[derive(Debug, Clone)]
pub(crate) struct PlaceRow {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: PlaceKind,
    pub name: String,
    pub position: i64,
    pub plan: [Option<f64>; 4],
    /// A room's corners as JSON, when it isn't a rectangle.
    pub outline: Option<String>,
    pub color: Option<String>,
}

impl PlaceRow {
    pub fn rect(&self) -> Option<Rect> {
        match (self.kind, self.plan) {
            (PlaceKind::Room | PlaceKind::Zone, [Some(x), Some(y), Some(w), Some(h)]) => {
                Some(Rect { x, y, w, h })
            }
            _ => None,
        }
    }

    pub fn outline(&self) -> Option<Vec<Point>> {
        if !matches!(self.kind, PlaceKind::Room | PlaceKind::Zone) {
            return None;
        }
        let pairs: Vec<[f64; 2]> = serde_json::from_str(self.outline.as_deref()?).ok()?;
        Some(pairs.into_iter().map(|[x, y]| Point { x, y }).collect())
    }

    pub fn pin(&self) -> Option<Point> {
        match (self.kind, self.plan) {
            (PlaceKind::Furniture, [Some(x), Some(y), _, _]) => Some(Point { x, y }),
            _ => None,
        }
    }

    pub fn crumb(&self) -> Crumb {
        Crumb {
            id: self.id.clone(),
            name: self.name.clone(),
            kind: self.kind,
        }
    }
}

/// Every place, loaded at once. Homes hold dozens or hundreds of places, so
/// walking the tree in memory is simpler and faster than recursive SQL.
pub(crate) struct PlaceIndex {
    pub rows: HashMap<String, PlaceRow>,
    children: HashMap<Option<String>, Vec<String>>,
}

impl PlaceIndex {
    pub fn load(conn: &Connection) -> Result<Self> {
        let mut stmt = conn.prepare(
            "SELECT id, parent_id, kind, name, position, plan_x, plan_y, plan_w, plan_h, color, plan_outline
             FROM places ORDER BY position, name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |row| {
                let kind: String = row.get(2)?;
                Ok(PlaceRow {
                    id: row.get(0)?,
                    parent_id: row.get(1)?,
                    kind: PlaceKind::parse(&kind).unwrap_or(PlaceKind::Container),
                    name: row.get(3)?,
                    position: row.get(4)?,
                    plan: [row.get(5)?, row.get(6)?, row.get(7)?, row.get(8)?],
                    color: row.get(9)?,
                    outline: row.get(10)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut children: HashMap<Option<String>, Vec<String>> = HashMap::new();
        for row in &rows {
            children
                .entry(row.parent_id.clone())
                .or_default()
                .push(row.id.clone());
        }
        let rows = rows.into_iter().map(|row| (row.id.clone(), row)).collect();
        Ok(PlaceIndex { rows, children })
    }

    pub fn get(&self, id: &str) -> Option<&PlaceRow> {
        self.rows.get(id)
    }

    /// The place and its ancestors, home first. Stops at broken links.
    pub fn path(&self, id: &str) -> Vec<Crumb> {
        let mut path = Vec::new();
        let mut current = self.rows.get(id);
        while let Some(row) = current {
            if path.len() > self.rows.len() {
                break; // a cycle; never written by this code, but don't hang
            }
            path.push(row.crumb());
            current = row.parent_id.as_deref().and_then(|p| self.rows.get(p));
        }
        path.reverse();
        path
    }

    /// The nearest place of `kind` on the path, including the place itself.
    pub fn ancestor_of_kind(&self, id: &str, kind: PlaceKind) -> Option<String> {
        self.path(id)
            .into_iter()
            .find(|crumb| crumb.kind == kind)
            .map(|crumb| crumb.id)
    }

    pub fn room_of(&self, id: &str) -> Option<String> {
        self.ancestor_of_kind(id, PlaceKind::Room)
    }

    pub fn zone_of(&self, id: &str) -> Option<String> {
        self.ancestor_of_kind(id, PlaceKind::Zone)
    }

    pub fn level_of(&self, id: &str) -> Option<String> {
        self.ancestor_of_kind(id, PlaceKind::Level)
    }

    /// Whether a home is split into levels.
    pub fn has_levels(&self, home_id: &str) -> bool {
        self.children_of(Some(home_id)).iter().any(|child| {
            self.rows
                .get(child)
                .is_some_and(|r| r.kind == PlaceKind::Level)
        })
    }

    pub fn children_of(&self, id: Option<&str>) -> &[String] {
        self.children
            .get(&id.map(str::to_string))
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    /// The place and everything inside it, parents before children.
    pub fn subtree(&self, id: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut stack = vec![id.to_string()];
        while let Some(next) = stack.pop() {
            if out.len() > self.rows.len() {
                break;
            }
            for child in self.children_of(Some(&next)).iter().rev() {
                stack.push(child.clone());
            }
            out.push(next);
        }
        out
    }

    /// All places in tree order: each parent followed by its children.
    pub fn tree_order(&self) -> Vec<String> {
        let mut out = Vec::new();
        for root in self.children_of(None) {
            out.extend(self.subtree(root));
        }
        out
    }

    /// Names along the path, room first, for the search index.
    pub fn search_text(&self, id: Option<&str>) -> String {
        id.map(|id| {
            self.path(id)
                .into_iter()
                .filter(|crumb| crumb.kind != PlaceKind::Home)
                .map(|crumb| crumb.name)
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default()
    }
}
