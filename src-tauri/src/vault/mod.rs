//! The vault in the desktop app: unlocking, locking itself after a while,
//! serving its photos, and the commands its screens use.
//!
//! The open vault lives here, in memory, and nowhere else. Its photos and
//! files reach the web view through the `vault:` protocol, decrypted on each
//! request and never cached. Commands that need both the library and the
//! vault lock the library first, always, so they can't deadlock.

mod hello;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use mathom_core::{
    AttachmentKind, Error, Item, ItemFilter, ItemInput, ItemSummary, Place, Slot, Store, Unlock,
    Vault, VaultSettings,
};
use serde::Serialize;
use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Emitter, Manager, State, UriSchemeContext, Wry};
use tauri_plugin_opener::OpenerExt;

use crate::AppState;

type Result<T> = std::result::Result<T, Error>;

/// Tells the UI the vault opened or closed, including when it locks itself.
const CHANGED: &str = "vault-changed";
/// Where files opened in other apps are decrypted to, until the vault locks.
const OPENED_DIR: &str = "mathom-vault-open";

#[derive(Default)]
pub struct VaultState {
    open: Mutex<Option<Vault>>,
    last_used: Mutex<Option<Instant>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    set_up: bool,
    open: bool,
    /// How it can be opened: passphrase, recovery and device.
    slots: Vec<Slot>,
    /// What this computer offers besides typing, like Windows Hello.
    device: Option<&'static str>,
    settings: VaultSettings,
    /// While it's open: how many items it holds, and how many records
    /// couldn't be read.
    count: Option<i64>,
    damaged: usize,
}

fn busy() -> Error {
    Error::Invalid("The library is busy after an error. Restart Mathom.".into())
}

fn locked() -> Error {
    Error::Invalid("The vault is locked.".into())
}

impl VaultState {
    fn touch(&self) {
        if let Ok(mut last) = self.last_used.lock() {
            *last = Some(Instant::now());
        }
    }

    fn is_open(&self) -> bool {
        self.open.lock().map(|v| v.is_some()).unwrap_or(false)
    }
}

/// Runs `f` with the library and the open vault.
fn with_both<T>(app: &AppHandle, f: impl FnOnce(&mut Store, &mut Vault) -> Result<T>) -> Result<T> {
    let library = app.state::<AppState>();
    let vault = app.state::<VaultState>();
    let mut store = library.0.lock().map_err(|_| busy())?;
    let mut open = vault.open.lock().map_err(|_| busy())?;
    let opened = open.as_mut().ok_or_else(locked)?;
    vault.touch();
    f(&mut store, opened)
}

/// Runs `f` with the open vault only.
fn with_vault<T>(app: &AppHandle, f: impl FnOnce(&mut Vault) -> Result<T>) -> Result<T> {
    let vault = app.state::<VaultState>();
    let mut open = vault.open.lock().map_err(|_| busy())?;
    let opened = open.as_mut().ok_or_else(locked)?;
    vault.touch();
    f(opened)
}

/// Slow work (Argon2, Windows Hello) runs off the async workers.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::Invalid(format!("Something went wrong: {e}")))?
}

fn status_of(app: &AppHandle) -> Result<VaultStatus> {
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
fn hello_available() -> bool {
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(hello::available)
}

/// Keeps an opened vault and protects the window while it's open.
fn opened(app: &AppHandle, vault: Vault) -> Result<()> {
    let state = app.state::<VaultState>();
    let protect = {
        let library = app.state::<AppState>();
        let store = library.0.lock().map_err(|_| busy())?;
        store.vault_settings()?.protect_screen
    };
    *state.open.lock().map_err(|_| busy())? = Some(vault);
    state.touch();
    protect_window(app, protect);
    let _ = app.emit(CHANGED, ());
    Ok(())
}

/// Locks the vault: drops the decrypted copy and the key, removes copies
/// opened in other apps, and lets the window be captured again.
pub fn lock(app: &AppHandle) {
    let state = app.state::<VaultState>();
    let was_open = match state.open.lock() {
        Ok(mut open) => open.take().is_some(),
        Err(poisoned) => poisoned.into_inner().take().is_some(),
    };
    clear_opened_copies();
    protect_window(app, false);
    if was_open {
        let _ = app.emit(CHANGED, ());
    }
}

fn protect_window(app: &AppHandle, protect: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_content_protected(protect);
    }
}

fn opened_dir() -> PathBuf {
    std::env::temp_dir().join(OPENED_DIR)
}

pub fn clear_opened_copies() {
    let _ = fs::remove_dir_all(opened_dir());
}

/// Locks the vault once it hasn't been used for as long as the settings say.
/// The UI counts down and locks sooner; this is the backstop for when it
/// can't, like a hidden or frozen window.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_secs(5));
            let state = app.state::<VaultState>();
            if !state.is_open() {
                continue;
            }
            let lock_after = {
                let library = app.state::<AppState>();
                let Ok(store) = library.0.lock() else {
                    continue;
                };
                store
                    .vault_settings()
                    .map(|s| s.lock_after)
                    .unwrap_or(VaultSettings::default().lock_after)
            };
            let idle = state
                .last_used
                .lock()
                .ok()
                .and_then(|last| last.map(|t| t.elapsed()))
                .unwrap_or_default();
            // A few seconds' grace, so the UI's own countdown goes first.
            if idle > Duration::from_secs(u64::from(lock_after) * 60 + 5) {
                lock(&app);
            }
        }
    });
}

/// Serves `vault:<id>` photos and files to the web view, decrypted, while the
/// vault is open.
pub fn serve(ctx: UriSchemeContext<'_, Wry>, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_start_matches('/').to_string();
    let app = ctx.app_handle();
    let state = app.state::<VaultState>();
    let found = state
        .open
        .lock()
        .ok()
        .and_then(|open| open.as_ref().map(|vault| vault.read_file(&id)));
    let response = Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    match found {
        Some(Ok((attachment, bytes))) => response
            .header(
                header::CONTENT_TYPE,
                attachment
                    .mime
                    .unwrap_or_else(|| "application/octet-stream".into()),
            )
            .body(bytes.to_vec()),
        _ => response.status(StatusCode::NOT_FOUND).body(Vec::new()),
    }
    .unwrap_or_default()
}

#[tauri::command]
pub async fn vault_status(app: AppHandle) -> Result<VaultStatus> {
    status_of(&app)
}

/// Sets up a vault opened by `passphrase` and opens it. Returns the recovery
/// key, to show once.
#[tauri::command]
pub async fn create_vault(app: AppHandle, passphrase: String) -> Result<String> {
    let handle = app.clone();
    let (vault, recovery) = blocking(move || {
        let library = handle.state::<AppState>();
        let mut store = library.0.lock().map_err(|_| busy())?;
        store.create_vault(&passphrase)
    })
    .await?;
    opened(&app, vault)?;
    Ok(recovery)
}

/// Opens the vault with a passphrase or, failing that, a recovery key.
#[tauri::command]
pub async fn unlock_vault(
    app: AppHandle,
    passphrase: Option<String>,
    recovery_key: Option<String>,
) -> Result<VaultStatus> {
    let handle = app.clone();
    let vault = blocking(move || {
        let library = handle.state::<AppState>();
        let store = library.0.lock().map_err(|_| busy())?;
        match (passphrase.as_deref(), recovery_key.as_deref()) {
            (Some(passphrase), _) => store.unlock_vault(Unlock::Passphrase(passphrase)),
            (None, Some(key)) => store.unlock_vault(Unlock::RecoveryKey(key)),
            (None, None) => Err(Error::Invalid("Type your passphrase.".into())),
        }
    })
    .await?;
    opened(&app, vault)?;
    status_of(&app)
}

/// Opens the vault with Windows Hello.
#[tauri::command]
pub async fn unlock_vault_with_device(app: AppHandle) -> Result<VaultStatus> {
    // Hello's dialog waits for the person, so the library isn't held meanwhile.
    let secret = blocking(|| hello::secret(false).map_err(Error::Invalid)).await?;
    let handle = app.clone();
    let vault = blocking(move || {
        let library = handle.state::<AppState>();
        let store = library.0.lock().map_err(|_| busy())?;
        store.unlock_vault(Unlock::Device(secret))
    })
    .await?;
    opened(&app, vault)?;
    status_of(&app)
}

#[tauri::command]
pub async fn lock_vault(app: AppHandle) -> Result<()> {
    lock(&app);
    Ok(())
}

/// Keeps the vault open while it's being used.
#[tauri::command]
pub async fn touch_vault(state: State<'_, VaultState>) -> Result<()> {
    state.touch();
    Ok(())
}

#[tauri::command]
pub async fn vault_items(app: AppHandle, filter: ItemFilter) -> Result<Vec<ItemSummary>> {
    with_vault(&app, |v| v.items(&filter))
}

#[tauri::command]
pub async fn vault_item(app: AppHandle, id: String) -> Result<Item> {
    with_vault(&app, |v| v.item(&id))
}

#[tauri::command]
pub async fn vault_search(app: AppHandle, query: String) -> Result<Vec<ItemSummary>> {
    with_vault(&app, |v| v.search(&query))
}

#[tauri::command]
pub async fn vault_places(app: AppHandle) -> Result<Vec<Place>> {
    with_vault(&app, |v| v.places())
}

#[tauri::command]
pub async fn create_vault_item(app: AppHandle, input: ItemInput) -> Result<Item> {
    with_both(&app, |s, v| v.create_item(s, input))
}

#[tauri::command]
pub async fn update_vault_item(app: AppHandle, id: String, input: ItemInput) -> Result<Item> {
    with_both(&app, |s, v| v.update_item(s, &id, input))
}

#[tauri::command]
pub async fn delete_vault_item(app: AppHandle, id: String) -> Result<()> {
    with_both(&app, |s, v| v.delete_item(s, &id))
}

/// Encrypts files the user picked into the vault. Returns the updated item.
#[tauri::command]
pub async fn add_vault_attachments(
    app: AppHandle,
    item_id: String,
    kind: AttachmentKind,
    paths: Vec<PathBuf>,
) -> Result<Item> {
    with_both(&app, |s, v| {
        for path in &paths {
            v.add_attachment(s, &item_id, kind, path)?;
        }
        v.item(&item_id)
    })
}

/// Returns the updated item.
#[tauri::command]
pub async fn remove_vault_attachment(app: AppHandle, id: String) -> Result<Item> {
    with_both(&app, |s, v| {
        let item_id = v.remove_attachment(s, &id)?;
        v.item(&item_id)
    })
}

/// Opens a file from the vault in the app the system uses for it. That app
/// needs a file on disk, so a decrypted copy is made in the temporary folder
/// and removed when the vault locks.
#[tauri::command]
pub async fn open_vault_attachment(app: AppHandle, id: String) -> Result<()> {
    let path = with_vault(&app, |v| {
        let (attachment, bytes) = v.read_file(&id)?;
        let dir = opened_dir().join(uuid_like(&attachment.id));
        fs::create_dir_all(&dir)?;
        let name = attachment
            .file_name
            .replace(['/', '\\', ':'], "_")
            .trim()
            .to_string();
        let path = dir.join(if name.is_empty() { "file".into() } else { name });
        fs::write(&path, bytes.as_slice())?;
        Ok(path)
    })?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| Error::Invalid(format!("Couldn't open it: {e}")))
}

/// Attachment ids are UUIDs; anything else is kept out of paths.
fn uuid_like(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect()
}

/// Moves an item from the library into the vault. Returns its vault id.
#[tauri::command]
pub async fn move_into_vault(app: AppHandle, id: String) -> Result<String> {
    with_both(&app, |s, v| s.move_into_vault(v, &id))
}

/// Moves an item out of the vault into the library. Returns its library id.
#[tauri::command]
pub async fn move_out_of_vault(app: AppHandle, id: String) -> Result<String> {
    with_both(&app, |s, v| s.move_out_of_vault(v, &id))
}

#[tauri::command]
pub async fn set_vault_passphrase(app: AppHandle, passphrase: String) -> Result<()> {
    let handle = app.clone();
    blocking(move || with_both(&handle, |s, v| s.set_vault_passphrase(v, &passphrase))).await
}

/// Makes a new recovery key and returns it. The old one stops working.
#[tauri::command]
pub async fn renew_vault_recovery_key(app: AppHandle) -> Result<String> {
    let handle = app.clone();
    blocking(move || with_both(&handle, |s, v| s.renew_vault_recovery_key(v))).await
}

/// Turns opening with Windows Hello on or off. Needs the vault open.
#[tauri::command]
pub async fn set_vault_device(app: AppHandle, on: bool) -> Result<VaultStatus> {
    if !app.state::<VaultState>().is_open() {
        return Err(locked());
    }
    if on {
        let secret = blocking(|| hello::secret(true).map_err(Error::Invalid)).await?;
        with_both(&app, |s, v| s.set_vault_device_secret(v, Some(&secret)))?;
    } else {
        with_both(&app, |s, v| s.set_vault_device_secret(v, None))?;
        blocking(|| {
            hello::forget();
            Ok(())
        })
        .await?;
    }
    status_of(&app)
}

#[tauri::command]
pub async fn set_vault_settings(app: AppHandle, settings: VaultSettings) -> Result<VaultStatus> {
    {
        let library = app.state::<AppState>();
        let mut store = library.0.lock().map_err(|_| busy())?;
        store.set_vault_settings(&settings)?;
    }
    if app.state::<VaultState>().is_open() {
        protect_window(&app, settings.protect_screen);
    }
    status_of(&app)
}

/// Deletes the vault and everything in it. Locks it first.
#[tauri::command]
pub async fn delete_vault(app: AppHandle) -> Result<()> {
    lock(&app);
    {
        let library = app.state::<AppState>();
        let mut store = library.0.lock().map_err(|_| busy())?;
        store.delete_vault()?;
    }
    blocking(|| {
        hello::forget();
        Ok(())
    })
    .await?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}
