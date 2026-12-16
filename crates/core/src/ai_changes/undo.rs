//! Taking back what AI apps changed: one change, or a whole batch. A change
//! is only undone while what it made is as the change left it, so undoing
//! never loses an edit made after it.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use super::{AiChange, ChangeKind};
use crate::store::now;
use crate::{Error, ItemInput, Result, Store};

/// What undoing a batch did.
#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BatchUndone {
    /// How many changes were undone.
    pub undone: u32,
    /// Why the others couldn't be, one line each.
    pub refused: Vec<String>,
}

impl Store {
    /// Takes a change back: a new thing or renewal goes, a moved or edited
    /// thing is as it was. Refused once the thing has been changed since.
    pub fn undo_ai_change(&mut self, id: &str) -> Result<AiChange> {
        let change = self.ai_change(id)?;
        if change.undone {
            return Err(Error::invalid("That's undone already."));
        }
        let (stamp, was_stamp, before): (String, Option<String>, Option<String>) =
            self.conn.query_row(
                "SELECT stamp, was_stamp, before FROM ai_changes WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )?;
        let now_stamp = match change.kind {
            ChangeKind::AddRenewal => self.renewal_stamp(&change.target_id)?,
            _ => self.item_stamp(&change.target_id)?,
        };
        match now_stamp {
            None => {
                return Err(Error::invalid(format!(
                    "{} isn't there any more.",
                    change.name
                )));
            }
            Some(now_stamp) if now_stamp != stamp => {
                return Err(Error::invalid(if self.changed_again(&change)? {
                    format!(
                        "{} was changed again after this. Undo that first.",
                        change.name
                    )
                } else {
                    format!(
                        "{} has been changed since, so undoing this would lose that. Change it back by hand.",
                        change.name
                    )
                }));
            }
            Some(_) => {}
        }
        match change.kind {
            ChangeKind::AddItem => self.delete_item(&change.target_id)?,
            ChangeKind::AddRenewal => self.delete_renewal(&change.target_id)?,
            ChangeKind::MoveItem | ChangeKind::EditItem => {
                let before =
                    before.ok_or_else(|| Error::invalid("This change can't be undone."))?;
                let input: ItemInput = serde_json::from_str(&before)?;
                self.update_item(&change.target_id, input)?;
                // As it was, down to when it was last changed, so a change
                // made before this one can be undone next.
                if let Some(was) = was_stamp {
                    self.conn.execute(
                        "UPDATE items SET updated_at = ?2 WHERE id = ?1",
                        params![change.target_id, was],
                    )?;
                }
            }
        }
        self.conn.execute(
            "UPDATE ai_changes SET state = 'undone', undone_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?;
        self.ai_change(id)
    }

    /// Undoes every change in a batch that isn't undone yet, newest first.
    /// One that can't be undone is left as it is, with the reason.
    pub fn undo_ai_batch(&mut self, batch: &str) -> Result<BatchUndone> {
        let ids: Vec<String> = {
            let mut statement = self.conn.prepare(
                "SELECT id FROM ai_changes WHERE batch = ?1 AND state = 'made'
                 ORDER BY made_at DESC, id DESC",
            )?;
            let rows = statement.query_map([batch], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        if ids.is_empty() {
            return Err(Error::invalid("There's nothing left to undo there."));
        }
        let mut done = BatchUndone::default();
        for id in ids {
            match self.undo_ai_change(&id) {
                Ok(_) => done.undone += 1,
                Err(Error::Invalid(reason)) => done.refused.push(reason),
                Err(error) => return Err(error),
            }
        }
        Ok(done)
    }

    /// Whether an AI app changed the same thing later, and that change still
    /// stands.
    fn changed_again(&self, change: &AiChange) -> Result<bool> {
        Ok(self
            .conn
            .query_row(
                "SELECT 1 FROM ai_changes WHERE target_id = ?1 AND state = 'made'
                 AND (made_at > ?2 OR (made_at = ?2 AND id > ?3)) LIMIT 1",
                params![change.target_id, change.made_at, change.id],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    }

    fn item_stamp(&self, id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT updated_at FROM items WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .optional()?)
    }

    pub(super) fn renewal_stamp(&self, id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT updated_at FROM renewals WHERE id = ?1",
                [id],
                |row| row.get(0),
            )
            .optional()?)
    }
}
