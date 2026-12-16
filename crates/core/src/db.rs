use rusqlite::Connection;

use crate::{Error, Result};

/// Schema changes, in order. Each runs once; `PRAGMA user_version` records
/// how many have run. Never edit one that has shipped: add a new one.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_initial.sql"),
    include_str!("../migrations/002_levels.sql"),
    include_str!("../migrations/003_item_fields.sql"),
    include_str!("../migrations/004_room_colours.sql"),
    include_str!("../migrations/005_room_outlines.sql"),
    include_str!("../migrations/006_scans.sql"),
    include_str!("../migrations/007_zones.sql"),
    include_str!("../migrations/008_vault.sql"),
    include_str!("../migrations/009_place_models.sql"),
    include_str!("../migrations/010_room_models.sql"),
    include_str!("../migrations/011_splat_models.sql"),
    include_str!("../migrations/012_room_shape_and_look.sql"),
    include_str!("../migrations/013_renewals.sql"),
    include_str!("../migrations/014_renewal_files.sql"),
    include_str!("../migrations/015_ai_changes.sql"),
    include_str!("../migrations/016_papers.sql"),
    include_str!("../migrations/017_paper_reading.sql"),
    include_str!("../migrations/018_piece_boxes.sql"),
];

pub fn configure(conn: &Connection) -> Result<()> {
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |row| row.get::<_, String>(0))?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    // Deleted rows are overwritten, not just unlinked, so an item moved into
    // the vault doesn't linger in free pages of the file.
    conn.pragma_update(None, "secure_delete", "ON")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

/// How many of the schema changes have run on this database: 0 for a new one.
pub fn version(conn: &Connection) -> Result<usize> {
    let applied: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    Ok(usize::try_from(applied).unwrap_or(0))
}

/// The version a library this build makes is at.
pub fn latest() -> usize {
    MIGRATIONS.len()
}

/// Whether a library at `version` is one made by an older MATHOM, which
/// opening will update.
pub fn is_older(version: usize) -> bool {
    version > 0 && version < MIGRATIONS.len()
}

/// Checks that a library opened read-only is at the version this build
/// knows, since it can't be brought up to date without writing to it.
pub fn check_version(conn: &Connection) -> Result<()> {
    match version(conn)? {
        n if n > MIGRATIONS.len() => Err(Error::TooNew),
        n if n < MIGRATIONS.len() => Err(Error::TooOld),
        _ => Ok(()),
    }
}

pub fn migrate(conn: &mut Connection) -> Result<()> {
    let applied = version(conn)?;
    if applied > MIGRATIONS.len() {
        return Err(Error::TooNew);
    }
    if applied == MIGRATIONS.len() {
        return Ok(());
    }
    // Rebuilding a table needs foreign keys off, and that can only change
    // outside a transaction. They're checked before anything is committed.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    let result = run(conn, applied);
    conn.pragma_update(None, "foreign_keys", "ON")?;
    result
}

fn run(conn: &mut Connection, applied: usize) -> Result<()> {
    let tx = conn.transaction()?;
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(applied) {
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (index + 1) as i64)?;
    }
    let broken: i64 = tx.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| {
        r.get(0)
    })?;
    if broken > 0 {
        return Err(Error::invalid(
            "Updating the library broke links between records.",
        ));
    }
    tx.commit()?;
    Ok(())
}
