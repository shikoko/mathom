//! The heart of Mathom: an SQLite database for what you own and where it is,
//! with photos and files kept next to it on disk.
//!
//! Everything here is plain Rust with no desktop dependencies, so it can be
//! tested on its own and reused by other front ends later.

mod ai_changes;
mod backup;
pub mod copies;
mod crypto;
mod db;
mod edits;
mod error;
mod item_models;
mod items;
mod model_files;
mod model_types;
mod models;
mod overview;
mod papers;
pub mod picture;
mod pieces;
mod places;
mod plan;
mod renewals;
mod scans;
mod search;
mod seed;
mod stats;
mod store;
mod types;
mod vault;

pub use ai_changes::{
    AiChange, Asked, BATCH_GAP_MINUTES, BatchUndone, ChangeKind, FieldChange, KEPT_DAYS,
};
pub use backup::BACKUPS_DIR;
pub use edits::*;
pub use error::{Error, Result};
pub use model_files::MODEL_TYPES;
pub use model_types::*;
pub use papers::{
    Lit, Paper, PaperFact, PaperFile, PaperFound, PaperHit, PaperInput, PaperKind, PaperRead,
    PaperReading, PaperReadout, PaperSource,
};
pub use pieces::{PieceBox, PiecePoses, PieceTurn};
pub use renewals::{
    DueReminder, Every, EveryUnit, ReminderSettings, Renewal, RenewalFile, RenewalInput,
    RenewalKind, RenewalVerb,
};
pub use scans::ScanTarget;
pub use stats::{Gap, GapKind, HomeStats, RoomStats, ValueStats};
pub use store::Store;
pub use types::*;
pub use vault::{Secret, Slot, Unlock, VAULT_PATH, Vault, VaultSettings};
