//! Where places sit on the floor plan, and changes to several places made
//! as one: a room moved with the zones and furniture in it, or a room taken
//! to another level and set down clear of the rooms there. Either all of a
//! change is saved or none of it is.

use rusqlite::{Connection, params};

use crate::edits::{PlaceEdit, PlanInput};
use crate::model::{Place, PlaceKind, Point, Rect};
use crate::places::change_place;
use crate::search;
use crate::store::{PlaceIndex, now};
use crate::{Error, Result, Store};

impl Store {
    /// Puts a room on its level's floor plan, a zone on its room's, or a
    /// piece of furniture in its room.
    pub fn set_place_plan(&mut self, id: &str, plan: PlanInput) -> Result<Place> {
        self.edit_places(vec![PlaceEdit {
            id: id.to_string(),
            plan: Some(plan),
            ..Default::default()
        }])?;
        self.place(id)
    }

    /// Makes several changes to places in one go, in order: each one's new
    /// name and parent, then its spot on the plan. If any of them can't be
    /// made, none are.
    pub fn edit_places(&mut self, edits: Vec<PlaceEdit>) -> Result<()> {
        let tx = self.conn.transaction()?;
        let mut moved = Vec::new();
        for edit in edits {
            // Each change sees the ones before it.
            let index = PlaceIndex::load(&tx)?;
            if change_place(&tx, &index, &edit.id, edit.name, edit.parent_id)? {
                moved.push(edit.id.clone());
            }
            if let Some(plan) = edit.plan {
                write_plan(&tx, &index, &edit.id, plan)?;
            }
        }
        if !moved.is_empty() {
            let index = PlaceIndex::load(&tx)?;
            let mut inside = Vec::new();
            for id in &moved {
                inside.extend(index.subtree(id));
            }
            search::reindex_items_in(&tx, &index, &inside)?;
        }
        tx.commit()?;
        Ok(())
    }
}

/// Puts a room on its level's floor plan, a zone on its room's, or a piece
/// of furniture in its room.
fn write_plan(conn: &Connection, index: &PlaceIndex, id: &str, plan: PlanInput) -> Result<()> {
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
    conn.execute(
        "UPDATE places SET plan_x = ?2, plan_y = ?3, plan_w = ?4, plan_h = ?5, plan_outline = ?6,
         updated_at = ?7 WHERE id = ?1",
        params![
            id,
            values[0],
            values[1],
            values[2],
            values[3],
            outline,
            now()
        ],
    )?;
    Ok(())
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
