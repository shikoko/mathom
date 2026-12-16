//! Furniture in a room's scan, moved and turned by hand. A room's scan is
//! one model, the room and all in it; where it has a piece (its box) lets
//! the piece be lifted out of it and stood somewhere else. The piece's pin
//! says where it stands now, and its turn the way it faces.
//!
//! Boxes are in their scan's own metres, so they go with it when it's lined
//! up again; a new scan of a room, or none, takes the old one's boxes with it
//! (migration 018).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::model_types::ModelKind;
use crate::models::MOST_METRES;
use crate::types::PlaceKind;
use crate::{Error, Result, Store};

/// Where a room's scan has a piece of furniture: a box in the scan's own
/// metres, round the scan's middle, standing on its floor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PieceBox {
    pub place_id: String,
    /// The room whose scan it's in.
    pub room_id: String,
    /// Which of the room's scans: its shape (a mesh) or its look (a splat).
    pub kind: ModelKind,
    /// Its middle.
    pub x: f64,
    pub z: f64,
    /// In metres: along the way its width runs, front to back, and tall.
    pub width: f64,
    pub depth: f64,
    pub height: f64,
    /// The way its width runs, in radians, as the scan's outline turns.
    pub angle: f64,
}

/// The way a piece moved or turned by hand faces on the plan.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PieceTurn {
    pub place_id: String,
    /// The way its width runs on the plan, in radians.
    pub turn: f64,
}

/// Every piece's boxes in its room's scans, and the turns of those turned by hand.
#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct PiecePoses {
    pub boxes: Vec<PieceBox>,
    pub turns: Vec<PieceTurn>,
}

impl Store {
    /// Every piece's boxes in its room's scans, and every piece's turn.
    pub fn piece_poses(&self) -> Result<PiecePoses> {
        let mut stmt = self.conn.prepare(
            "SELECT place_id, room_id, kind, x, z, width, depth, height, angle
             FROM piece_boxes ORDER BY place_id, kind",
        )?;
        let boxes = stmt
            .query_map([], |row| {
                Ok(PieceBox {
                    place_id: row.get(0)?,
                    room_id: row.get(1)?,
                    kind: ModelKind::from_str(&row.get::<_, String>(2)?),
                    x: row.get(3)?,
                    z: row.get(4)?,
                    width: row.get(5)?,
                    depth: row.get(6)?,
                    height: row.get(7)?,
                    angle: row.get(8)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut stmt = self
            .conn
            .prepare("SELECT place_id, turn FROM piece_turns ORDER BY place_id")?;
        let turns = stmt
            .query_map([], |row| {
                Ok(PieceTurn {
                    place_id: row.get(0)?,
                    turn: row.get(1)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(PiecePoses { boxes, turns })
    }

    /// Keeps where rooms' scans have pieces, in place of any box a piece had
    /// in the same scan. All of them are kept, or none.
    pub fn keep_piece_boxes(&mut self, boxes: Vec<PieceBox>) -> Result<()> {
        let index = self.place_index()?;
        let tx = self.conn.transaction()?;
        for b in &boxes {
            let piece = index.get(&b.place_id).ok_or(Error::NotFound("place"))?;
            let room = index.get(&b.room_id).ok_or(Error::NotFound("place"))?;
            if piece.kind != PlaceKind::Furniture || room.kind != PlaceKind::Room {
                return Err(Error::invalid("Only furniture stands in a room's scan."));
            }
            let has: bool = tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM place_models WHERE place_id = ?1 AND kind = ?2)",
                params![b.room_id, b.kind.as_str()],
                |row| row.get(0),
            )?;
            if !has {
                return Err(Error::NotFound("scan"));
            }
            let at = [b.x, b.z, b.angle];
            let size = [b.width, b.depth, b.height];
            if at.iter().any(|v| !v.is_finite() || v.abs() > MOST_METRES)
                || size
                    .iter()
                    .any(|v| !v.is_finite() || *v <= 0.0 || *v > MOST_METRES)
            {
                return Err(Error::invalid("That piece's size doesn't look right."));
            }
            tx.execute(
                "INSERT INTO piece_boxes (place_id, room_id, kind, x, z, width, depth, height, angle)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT (place_id, kind) DO UPDATE SET
                     room_id = excluded.room_id, x = excluded.x, z = excluded.z,
                     width = excluded.width, depth = excluded.depth,
                     height = excluded.height, angle = excluded.angle",
                params![
                    b.place_id,
                    b.room_id,
                    b.kind.as_str(),
                    b.x,
                    b.z,
                    b.width,
                    b.depth,
                    b.height,
                    b.angle.rem_euclid(std::f64::consts::TAU)
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Turns a piece by hand: the way its width runs on the plan (radians).
    /// None lets it face as its room's scan has it again.
    pub fn turn_piece(&mut self, place_id: &str, turn: Option<f64>) -> Result<()> {
        let index = self.place_index()?;
        let row = index.get(place_id).ok_or(Error::NotFound("place"))?;
        if row.kind != PlaceKind::Furniture {
            return Err(Error::invalid("Only furniture turns where it stands."));
        }
        match turn {
            Some(turn) if !turn.is_finite() => Err(Error::invalid("That isn't a turn.")),
            Some(turn) => {
                self.conn.execute(
                    "INSERT INTO piece_turns (place_id, turn) VALUES (?1, ?2)
                     ON CONFLICT (place_id) DO UPDATE SET turn = excluded.turn",
                    params![place_id, turn.rem_euclid(std::f64::consts::TAU)],
                )?;
                Ok(())
            }
            None => {
                self.conn
                    .execute("DELETE FROM piece_turns WHERE place_id = ?1", [place_id])?;
                Ok(())
            }
        }
    }
}
