//! How the vault behaves: when it locks itself and whether it hides from
//! screenshots. Kept in the library's settings table.

use rusqlite::params;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Error, Result, Store};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VaultSettings {
    /// Minutes without using the vault before it locks itself.
    pub lock_after: u32,
    /// Keeps the window out of screenshots and screen sharing while the vault
    /// is open, where the system allows it.
    pub protect_screen: bool,
}

impl Default for VaultSettings {
    fn default() -> Self {
        VaultSettings {
            lock_after: 5,
            protect_screen: true,
        }
    }
}

impl Store {
    pub fn vault_settings(&self) -> Result<VaultSettings> {
        let mut settings = VaultSettings::default();
        let mut stmt = self.conn.prepare(
            "SELECT key, value FROM settings WHERE key IN ('vault_lock_after', 'vault_protect_screen')",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for (key, value) in rows {
            match key.as_str() {
                "vault_lock_after" => {
                    if let Ok(minutes) = value.parse() {
                        settings.lock_after = minutes;
                    }
                }
                _ => settings.protect_screen = value != "off",
            }
        }
        Ok(settings)
    }

    pub fn set_vault_settings(&mut self, settings: &VaultSettings) -> Result<()> {
        if !(1..=60).contains(&settings.lock_after) {
            return Err(Error::invalid(
                "The vault locks itself after 1 to 60 minutes.",
            ));
        }
        let tx = self.conn.transaction()?;
        for (key, value) in [
            ("vault_lock_after", settings.lock_after.to_string()),
            (
                "vault_protect_screen",
                if settings.protect_screen { "on" } else { "off" }.to_string(),
            ),
        ] {
            tx.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}
