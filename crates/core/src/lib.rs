//! The heart of Mathom: an SQLite database for what you own and where it is,
//! with photos and files kept next to it on disk.
//!
//! Everything here is plain Rust with no desktop dependencies, so it can be
//! tested on its own and reused by other front ends later.

mod backup;
mod db;
mod edits;
mod error;
mod items;
mod model;
mod models;
mod overview;
pub mod picture;
mod places;
mod plan;
mod scans;
mod search;
mod seed;
mod stats;
mod store;
mod vault;

pub use backup::BACKUPS_DIR;
pub use edits::*;
pub use error::{Error, Result};
pub use model::*;
pub use models::MODEL_TYPES;
pub use scans::ScanTarget;
pub use stats::{Gap, GapKind, HomeStats, RoomStats, ValueStats};
pub use store::Store;
pub use vault::{Secret, Slot, Unlock, VAULT_PATH, Vault, VaultSettings};
