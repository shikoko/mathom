//! What the vault's screens are told about it.

use mathom_core::{Slot, Vault, VaultSettings};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use ts_rs::TS;

use super::{Result, VaultState, busy, hello};
use crate::AppState;

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    set_up: bool,
    open: bool,
    /// How it can be opened: passphrase, recovery and device.
    slots: Vec<Slot>,
    /// What this computer offers besides typing, like Windows Hello.
    #[ts(type = "\"windowsHello\" | null")]
    device: Option<&'static str>,
    settings: VaultSettings,
    /// While it's open: how many items it holds, and how many records
    /// couldn't be read.
    count: Option<i64>,
    damaged: usize,
}

pub(super) fn status_of(app: &AppHandle) -> Result<VaultStatus> {
    let library = app.state::<AppState>();
    let vault = app.state::<VaultState>();
    let store = library.0.lock().map_err(|_| busy())?;
    let open = vault.open.lock().map_err(|_| busy())?;
    let slots = store.vault_slots()?;
    Ok(VaultStatus {
        set_up: !slots.is_empty(),
        open: open.is_some(),
        slots,
        device: hello_available().then_some(hello::NAME),
        settings: store.vault_settings()?,
        count: open.as_ref().map(Vault::count).transpose()?,
        damaged: open.as_ref().map(Vault::damaged).unwrap_or(0),
    })
}

/// Whether Windows Hello is set up on this computer. Asked once; it takes a
/// moment and doesn't change while MATHOM runs.
pub(super) fn hello_available() -> bool {
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(hello::available)
}
