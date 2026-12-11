use std::collections::HashMap;

use rusqlite::{Connection, params};

use crate::edits::{NewPlace, PlaceChanges, PlaceEdit};
use crate::search;
use crate::store::{PlaceIndex, new_id, now};
use crate::types::{Place, PlaceKind, SWATCHES};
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

    /// Adds a place. A position puts it there among its siblings and moves
    /// the ones from that position on up by one; without one it goes last.
    /// The first level added to a home that has rooms gets a "Ground floor"
    /// level beside it, holding the rooms that were there.
    pub fn create_place(&mut self, input: NewPlace) -> Result<Place> {
        let name = place_name(&input.name)?;
        let index = self.place_index()?;
        check_parent(&index, input.kind, input.parent_id.as_deref())?;
        let tx = self.conn.transaction()?;
        let mut moved_rooms = false;
        if input.kind == PlaceKind::Level
            && let Some(home_id) = input.parent_id.as_deref()
            && !index.has_levels(home_id)
            && index
                .children_of(Some(home_id))
                .iter()
                .any(|id| index.get(id).is_some_and(|r| r.kind == PlaceKind::Room))
        {
            let ground = insert_place(
                &tx,
                Some(home_id),
                PlaceKind::Level,
                "Ground floor",
                0,
                [None; 4],
            )?;
            tx.execute(
                "UPDATE places SET parent_id = ?2, updated_at = ?3
                 WHERE parent_id = ?1 AND kind = 'room'",
                params![home_id, ground, now()],
            )?;
            moved_rooms = true;
        }
        let position = match input.position {
            Some(position) => {
                tx.execute(
                    "UPDATE places SET position = position + 1
                     WHERE parent_id IS ?1 AND position >= ?2",
                    params![input.parent_id, position],
                )?;
                position
            }
            None => next_position(&tx, input.parent_id.as_deref())?,
        };
        let id = insert_place(
            &tx,
            input.parent_id.as_deref(),
            input.kind,
            &name,
            position,
            [None; 4],
        )?;
        if moved_rooms && let Some(home_id) = input.parent_id.as_deref() {
            let index = PlaceIndex::load(&tx)?;
            search::reindex_items_in(&tx, &index, &index.subtree(home_id))?;
        }
        tx.commit()?;
        self.place(&id)
    }

    /// Colours a room on the plan: a swatch name, a custom `#rrggbb`, or
    /// None for the theme's own colour.
    pub fn set_place_color(&mut self, id: &str, color: Option<String>) -> Result<Place> {
        let index = self.place_index()?;
        let row = index.get(id).ok_or(Error::NotFound("place"))?;
        if row.kind != PlaceKind::Room {
            return Err(Error::invalid("Only rooms have a colour on the plan."));
        }
        let color = room_color(color)?;
        self.conn.execute(
            "UPDATE places SET color = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, color, now()],
        )?;
        self.place(id)
    }

    /// Renames a place or moves it somewhere else. Items inside move with it.
    pub fn update_place(&mut self, id: &str, changes: PlaceChanges) -> Result<Place> {
        self.edit_places(vec![PlaceEdit {
            id: id.to_string(),
            name: changes.name,
            parent_id: changes.parent_id,
            plan: None,
        }])?;
        self.place(id)
    }

    /// Names the floor a home's rooms are on, before it has levels: it
    /// becomes the home's first level, holding those rooms. In a home with
    /// no rooms yet, it's simply the first level.
    pub fn name_ground_floor(&mut self, home_id: &str, name: &str) -> Result<Place> {
        let name = place_name(name)?;
        let index = self.place_index()?;
        check_parent(&index, PlaceKind::Level, Some(home_id))?;
        if index.has_levels(home_id) {
            return Err(Error::invalid("This home's floors already have names."));
        }
        let tx = self.conn.transaction()?;
        let id = insert_place(&tx, Some(home_id), PlaceKind::Level, &name, 0, [None; 4])?;
        tx.execute(
            "UPDATE places SET parent_id = ?2, updated_at = ?3
             WHERE parent_id = ?1 AND kind = 'room'",
            params![home_id, id, now()],
        )?;
        let index = PlaceIndex::load(&tx)?;
        search::reindex_items_in(&tx, &index, &index.subtree(home_id))?;
        tx.commit()?;
        self.place(&id)
    }

    /// Deletes a place. A zone is only a part of its room, so what's in it
    /// goes back to the room. Anything else goes with every place inside it,
    /// and the items stored in them stay in the library with no place.
    pub fn delete_place(&mut self, id: &str) -> Result<()> {
        let index = self.place_index()?;
        let row = index.get(id).ok_or(Error::NotFound("place"))?;
        if row.kind == PlaceKind::Zone
            && let Some(room) = row.parent_id.as_deref()
        {
            let tx = self.conn.transaction()?;
            let start = next_position(&tx, Some(room))?;
            for (n, child) in index.children_of(Some(id)).iter().enumerate() {
                tx.execute(
                    "UPDATE places SET parent_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
                    params![child, room, start + n as i64, now()],
                )?;
            }
            tx.execute(
                "UPDATE items SET place_id = ?2, updated_at = ?3 WHERE place_id = ?1",
                params![id, room, now()],
            )?;
            let moved = index.subtree(id);
            tx.execute("DELETE FROM places WHERE id = ?1", [id])?;
            let index = PlaceIndex::load(&tx)?;
            let moved: Vec<String> = moved.into_iter().filter(|p| p != id).collect();
            search::reindex_items_in(&tx, &index, &[moved, vec![room.to_string()]].concat())?;
            tx.commit()?;
            return Ok(());
        }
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
        let gone = index.subtree(id);
        let ids = serde_json::to_string(&gone)?;
        let tx = self.conn.transaction()?;
        let unplaced: Vec<String> = tx
            .prepare("SELECT id FROM items WHERE place_id IN (SELECT value FROM json_each(?1))")?
            .query_map([&ids], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        tx.execute(
            "UPDATE items SET place_id = NULL, updated_at = ?2
             WHERE place_id IN (SELECT value FROM json_each(?1))",
            params![ids, now()],
        )?;
        // Inside out, so no place is left without its parent.
        for place in gone.iter().rev() {
            tx.execute("DELETE FROM places WHERE id = ?1", [place])?;
        }
        let index = PlaceIndex::load(&tx)?;
        for item in &unplaced {
            search::reindex_item(&tx, &index, item)?;
        }
        tx.commit()?;
        // Their scans' rows went with them.
        for place in &gone {
            self.remove_model_files(place);
        }
        Ok(())
    }
}

/// Renames a place and moves it under another parent, as asked. Says
/// whether anything changed that search needs to know about.
pub(crate) fn change_place(
    conn: &Connection,
    index: &PlaceIndex,
    id: &str,
    name: Option<String>,
    parent_id: Option<String>,
) -> Result<bool> {
    let row = index.get(id).ok_or(Error::NotFound("place"))?;
    let mut changed = false;
    if let Some(name) = name {
        let name = place_name(&name)?;
        conn.execute(
            "UPDATE places SET name = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, name, now()],
        )?;
        changed = true;
    }
    if let Some(parent_id) = parent_id
        && row.parent_id.as_deref() != Some(parent_id.as_str())
    {
        if index.get(&parent_id).is_none() {
            return Err(Error::NotFound("place"));
        }
        if index.subtree(id).contains(&parent_id) {
            return Err(Error::invalid("A place can't go inside itself."));
        }
        check_parent(index, row.kind, Some(&parent_id))?;
        let position = next_position(conn, Some(&parent_id))?;
        conn.execute(
            "UPDATE places SET parent_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
            params![id, parent_id, position, now()],
        )?;
        // Where furniture stood belongs to its old room's floor. In another
        // room it takes a spot of its own until it's placed.
        if row.kind == PlaceKind::Furniture && index.room_of(id) != index.room_of(&parent_id) {
            conn.execute(
                "UPDATE places SET plan_x = NULL, plan_y = NULL WHERE id = ?1",
                [id],
            )?;
        }
        changed = true;
    }
    Ok(changed)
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

/// Whether a place of `kind` may go inside `parent_id`.
fn check_parent(index: &PlaceIndex, kind: PlaceKind, parent_id: Option<&str>) -> Result<()> {
    let parent = match parent_id {
        Some(id) => Some(index.get(id).ok_or(Error::NotFound("place"))?),
        None => None,
    };
    check_fits(kind, parent.map(|p| p.kind))?;
    if kind == PlaceKind::Room
        && let Some(home) = parent.filter(|p| p.kind == PlaceKind::Home)
        && index.has_levels(&home.id)
    {
        return Err(Error::invalid(
            "This home has levels. Put the room on one of them.",
        ));
    }
    Ok(())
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

/// A swatch name or `#rrggbb`, tidied; blank is no colour.
fn room_color(color: Option<String>) -> Result<Option<String>> {
    let Some(color) = color.map(|c| c.trim().to_ascii_lowercase()) else {
        return Ok(None);
    };
    if color.is_empty() {
        return Ok(None);
    }
    let hex = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if hex || SWATCHES.contains(&color.as_str()) {
        Ok(Some(color))
    } else {
        Err(Error::invalid("That isn't a colour a room can have."))
    }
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
        outline: row.outline(),
        pin: row.pin(),
        color: if row.kind == PlaceKind::Room {
            row.color.clone()
        } else {
            None
        },
        room_id: index.room_of(id),
        zone_id: index.zone_of(id),
        level_id: index.level_of(id),
        ancestors,
        item_count: counts.get(id).copied().unwrap_or(0),
        total_count,
    }
}
