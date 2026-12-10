use std::collections::HashMap;

use rusqlite::{Connection, params};

use crate::model::{NewPlace, Place, PlaceChanges, PlaceKind, PlanInput, Point, Rect, SWATCHES};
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

    /// Puts a room on its level's floor plan, a zone on its room's, or a
    /// piece of furniture in its room.
    pub fn set_place_plan(&mut self, id: &str, plan: PlanInput) -> Result<Place> {
        let index = self.place_index()?;
        let row = index.get(id).ok_or(Error::NotFound("place"))?;
        let finite = |values: &[f64]| values.iter().all(|v| v.is_finite() && v.abs() < 1e6);
        let mut outline = None;
        let values = match (row.kind, plan.rect, plan.pin) {
            (PlaceKind::Room | PlaceKind::Zone, _, _) if plan.outline.is_some() => {
                let corners = plan.outline.unwrap_or_default();
                let r = check_outline(&corners)?;
                let pairs: Vec<[f64; 2]> = corners.iter().map(|p| [p.x, p.y]).collect();
                outline =
                    Some(serde_json::to_string(&pairs).map_err(|e| Error::invalid(e.to_string()))?);
                [Some(r.x), Some(r.y), Some(r.w), Some(r.h)]
            }
            (PlaceKind::Room | PlaceKind::Zone, Some(r), _) => {
                if !finite(&[r.x, r.y, r.w, r.h]) || r.w < 10.0 || r.h < 10.0 {
                    return Err(Error::invalid(format!(
                        "That {} is too small to draw.",
                        row.kind.label()
                    )));
                }
                [Some(r.x), Some(r.y), Some(r.w), Some(r.h)]
            }
            (PlaceKind::Furniture, _, Some(p)) => {
                if !finite(&[p.x, p.y]) {
                    return Err(Error::invalid("That spot isn't on the plan."));
                }
                [Some(p.x), Some(p.y), None, None]
            }
            (PlaceKind::Room | PlaceKind::Zone, None, _) => {
                return Err(Error::invalid(format!(
                    "A {} needs a rectangle on the plan.",
                    row.kind.label()
                )));
            }
            (PlaceKind::Furniture, _, None) => {
                return Err(Error::invalid("Furniture needs a spot on the plan."));
            }
            (kind, _, _) => {
                return Err(Error::invalid(format!(
                    "A {} has no place on the plan.",
                    kind.label()
                )));
            }
        };
        self.conn.execute(
            "UPDATE places SET plan_x = ?2, plan_y = ?3, plan_w = ?4, plan_h = ?5, plan_outline = ?6,
             updated_at = ?7 WHERE id = ?1",
            params![id, values[0], values[1], values[2], values[3], outline, now()],
        )?;
        self.place(id)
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
            if index.get(&parent_id).is_none() {
                return Err(Error::NotFound("place"));
            }
            if index.subtree(id).contains(&parent_id) {
                return Err(Error::invalid("A place can't go inside itself."));
            }
            check_parent(&index, row.kind, Some(&parent_id))?;
            let position = next_position(&tx, Some(&parent_id))?;
            tx.execute(
                "UPDATE places SET parent_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
                params![id, parent_id, position, now()],
            )?;
            // Where furniture stood belongs to its old room's floor. In
            // another room it takes a spot of its own until it's placed.
            if row.kind == PlaceKind::Furniture && index.room_of(id) != index.room_of(&parent_id) {
                tx.execute(
                    "UPDATE places SET plan_x = NULL, plan_y = NULL WHERE id = ?1",
                    [id],
                )?;
            }
        }
        let index = PlaceIndex::load(&tx)?;
        search::reindex_items_in(&tx, &index, &index.subtree(id))?;
        tx.commit()?;
        self.place(id)
    }

    /// Deletes an empty place. Places that still hold things are refused, so
    /// nothing is ever lost by accident. A zone is only a part of its room,
    /// so what's in it goes back to the room.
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
        // Its scan's row went with it.
        self.remove_model_files(id);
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

/// Most corners a room's outline can have.
const MAX_CORNERS: usize = 64;

/// Checks a room's outline: enough corners on the plan, walls that don't
/// cross, and floor big enough to draw. Gives the box around it.
fn check_outline(corners: &[Point]) -> Result<Rect> {
    if corners.len() < 3 {
        return Err(Error::invalid("A room needs at least three corners."));
    }
    if corners.len() > MAX_CORNERS {
        return Err(Error::invalid(format!(
            "A room can have at most {MAX_CORNERS} corners."
        )));
    }
    if !corners
        .iter()
        .all(|p| p.x.is_finite() && p.y.is_finite() && p.x.abs() < 1e6 && p.y.abs() < 1e6)
    {
        return Err(Error::invalid("Those corners aren't on the plan."));
    }
    let n = corners.len();
    let wall = |i: usize| (corners[i], corners[(i + 1) % n]);
    for i in 0..n {
        for j in i + 1..n {
            // Walls that meet at a corner don't count as crossing.
            if j == i + 1 || (i == 0 && j == n - 1) {
                continue;
            }
            if walls_cross(wall(i), wall(j)) {
                return Err(Error::invalid("That room's walls cross each other."));
            }
        }
    }
    let twice_area: f64 = (0..n)
        .map(|i| {
            let (a, b) = wall(i);
            a.x * b.y - b.x * a.y
        })
        .sum();
    if twice_area.abs() / 2.0 < 100.0 {
        return Err(Error::invalid("That room is too small to draw."));
    }
    let (mut left, mut top) = (f64::INFINITY, f64::INFINITY);
    let (mut right, mut bottom) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for p in corners {
        left = left.min(p.x);
        top = top.min(p.y);
        right = right.max(p.x);
        bottom = bottom.max(p.y);
    }
    Ok(Rect {
        x: left,
        y: top,
        w: right - left,
        h: bottom - top,
    })
}

/// Whether two walls touch or cross anywhere.
fn walls_cross((a, b): (Point, Point), (c, d): (Point, Point)) -> bool {
    let side = |p: Point, q: Point, r: Point| (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    let on = |p: Point, q: Point, r: Point| {
        r.x >= p.x.min(q.x) && r.x <= p.x.max(q.x) && r.y >= p.y.min(q.y) && r.y <= p.y.max(q.y)
    };
    let (d1, d2) = (side(c, d, a), side(c, d, b));
    let (d3, d4) = (side(a, b, c), side(a, b, d));
    if ((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0))
        && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))
    {
        return true;
    }
    (d1 == 0.0 && on(c, d, a))
        || (d2 == 0.0 && on(c, d, b))
        || (d3 == 0.0 && on(a, b, c))
        || (d4 == 0.0 && on(a, b, d))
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
