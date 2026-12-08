use std::collections::HashMap;

use rusqlite::{Connection, params};

use crate::model::{NewPlace, Place, PlaceChanges, PlaceKind};
use crate::search;
use crate::store::{PlaceIndex, new_id, now};
use crate::{Error, Result, Store};

impl Store {
    /// Every place in tree order: each home, then its rooms, each followed by
    /// what's inside it.
    pub fn places(&self) -> Result<Vec<Place>> {
        let index = self.place_index()?;
        let counts = direct_counts(&self.conn)?;
        Ok(index
            .tree_order()
            .iter()
            .map(|id| build_place(&index, &counts, id))
            .collect())
    }

    pub fn place(&self, id: &str) -> Result<Place> {
        let index = self.place_index()?;
        if index.get(id).is_none() {
            return Err(Error::NotFound("place"));
        }
        let counts = direct_counts(&self.conn)?;
        Ok(build_place(&index, &counts, id))
    }

    pub fn create_place(&mut self, input: NewPlace) -> Result<Place> {
        let name = place_name(&input.name)?;
        let index = self.place_index()?;
        let parent_kind = match input.parent_id.as_deref() {
            Some(parent_id) => Some(index.get(parent_id).ok_or(Error::NotFound("place"))?.kind),
            None => None,
        };
        check_fits(input.kind, parent_kind)?;
        let position = next_position(&self.conn, input.parent_id.as_deref())?;
        let id = insert_place(
            &self.conn,
            input.parent_id.as_deref(),
            input.kind,
            &name,
            position,
            [None; 4],
        )?;
        self.place(&id)
    }

    /// Renames a place or moves it somewhere else. Items inside move with it.
    pub fn update_place(&mut self, id: &str, changes: PlaceChanges) -> Result<Place> {
        let index = self.place_index()?;
        let row = index.get(id).ok_or(Error::NotFound("place"))?.clone();
        let tx = self.conn.transaction()?;
        if let Some(name) = changes.name {
            let name = place_name(&name)?;
            tx.execute(
                "UPDATE places SET name = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, name, now()],
            )?;
        }
        if let Some(parent_id) = changes.parent_id
            && row.parent_id.as_deref() != Some(parent_id.as_str())
        {
            let parent = index.get(&parent_id).ok_or(Error::NotFound("place"))?;
            if index.subtree(id).contains(&parent_id) {
                return Err(Error::invalid("A place can't go inside itself."));
            }
            check_fits(row.kind, Some(parent.kind))?;
            let position = next_position(&tx, Some(&parent_id))?;
            tx.execute(
                "UPDATE places SET parent_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
                params![id, parent_id, position, now()],
            )?;
        }
        let index = PlaceIndex::load(&tx)?;
        search::reindex_items_in(&tx, &index, &index.subtree(id))?;
        tx.commit()?;
        self.place(id)
    }

    /// Deletes an empty place. Places that still hold things are refused, so
    /// nothing is ever lost by accident.
    pub fn delete_place(&mut self, id: &str) -> Result<()> {
        let index = self.place_index()?;
        let row = index.get(id).ok_or(Error::NotFound("place"))?;
        if row.kind == PlaceKind::Home {
            let homes = index
                .rows
                .values()
                .filter(|r| r.kind == PlaceKind::Home)
                .count();
            if homes <= 1 {
                return Err(Error::invalid("Mathom needs at least one home."));
            }
        }
        if !index.children_of(Some(id)).is_empty() {
            return Err(Error::invalid(format!(
                "{} still has places inside. Move or delete those first.",
                row.name
            )));
        }
        let items: i64 = self.conn.query_row(
            "SELECT count(*) FROM items WHERE place_id = ?1",
            [id],
            |r| r.get(0),
        )?;
        if items > 0 {
            return Err(Error::invalid(format!(
                "{} still has {} in it. Move {} first.",
                row.name,
                if items == 1 { "an item" } else { "items" },
                if items == 1 { "it" } else { "them" },
            )));
        }
        self.conn
            .execute("DELETE FROM places WHERE id = ?1", [id])?;
        Ok(())
    }
}

fn place_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::invalid("Give the place a name."));
    }
    if name.chars().count() > 120 {
        return Err(Error::invalid("That name is too long."));
    }
    Ok(name.to_string())
}

fn check_fits(kind: PlaceKind, parent: Option<PlaceKind>) -> Result<()> {
    if kind.fits_in(parent) {
        return Ok(());
    }
    Err(Error::invalid(match parent {
        None => format!("A {} needs to be inside another place.", kind.label()),
        Some(parent) if kind == PlaceKind::Home => {
            format!("A home can't go inside a {}.", parent.label())
        }
        Some(parent) => format!("A {} can't go inside a {}.", kind.label(), parent.label()),
    }))
}

fn next_position(conn: &Connection, parent_id: Option<&str>) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT coalesce(max(position) + 1, 0) FROM places WHERE parent_id IS ?1",
        [parent_id],
        |r| r.get(0),
    )?)
}

pub(crate) fn insert_place(
    conn: &Connection,
    parent_id: Option<&str>,
    kind: PlaceKind,
    name: &str,
    position: i64,
    plan: [Option<f64>; 4],
) -> Result<String> {
    let id = new_id();
    let now = now();
    conn.execute(
        "INSERT INTO places (id, parent_id, kind, name, position, plan_x, plan_y, plan_w, plan_h, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
        params![id, parent_id, kind.as_str(), name, position, plan[0], plan[1], plan[2], plan[3], now],
    )?;
    Ok(id)
}

pub(crate) fn direct_counts(conn: &Connection) -> Result<HashMap<String, i64>> {
    let mut stmt = conn.prepare(
        "SELECT place_id, count(*) FROM items WHERE place_id IS NOT NULL GROUP BY place_id",
    )?;
    let counts = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<rusqlite::Result<HashMap<String, i64>>>()?;
    Ok(counts)
}

pub(crate) fn build_place(index: &PlaceIndex, counts: &HashMap<String, i64>, id: &str) -> Place {
    let row = &index.rows[id];
    let mut ancestors = index.path(id);
    ancestors.pop();
    let total_count = index
        .subtree(id)
        .iter()
        .map(|place| counts.get(place).copied().unwrap_or(0))
        .sum();
    Place {
        id: row.id.clone(),
        parent_id: row.parent_id.clone(),
        kind: row.kind,
        name: row.name.clone(),
        position: row.position,
        rect: row.rect(),
        pin: row.pin(),
        room_id: index.room_of(id),
        ancestors,
        item_count: counts.get(id).copied().unwrap_or(0),
        total_count,
    }
}
