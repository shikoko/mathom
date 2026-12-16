//! The 3D maker: an AI service that makes a 3D model from a photo, for
//! putting a piece of furniture in a scanned room in place of the one the
//! scan has. Tripo, on the person's own account and key (kept like the
//! assistant's, in the system's store for secrets). What it's set to lives in
//! `maker.json` in the data folder. A shop's page about the piece gives the
//! photo and the size (`shop`, `dims`); `make` does the rest.

pub mod dims;
mod html;
pub mod make;
pub mod shop;
pub mod tripo;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use reqwest::{Client, Response};
use serde::{Deserialize, Serialize};
use tauri::State;
use ts_rs::TS;

use crate::assistant::KeyInfo;
use crate::keys;

/// The key's name in the system's store.
const KEY: &str = "tripo";
const FILE: &str = "maker.json";

/// What's saved in `maker.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "MakerSettings", optional_fields = nullable)]
pub struct Settings {
    /// Tripo's key, once one is added: a hint of it, and where it's kept.
    pub key: Option<KeyInfo>,
}

/// A key that works, saved, and the credits left on its account.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "MakerCheck")]
pub struct Check {
    pub settings: Settings,
    pub credits: f64,
}

pub struct Maker {
    dir: PathBuf,
    /// Where pages' photos and models made wait, beside staged models (cleared when MATHOM starts).
    incoming: PathBuf,
    settings: Mutex<Settings>,
    http: Client,
}

impl Maker {
    pub fn new(dir: &Path, incoming: PathBuf) -> Self {
        let settings = fs::read_to_string(dir.join(FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        crate::assistant::install_crypto();
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .user_agent(concat!(
                "Mozilla/5.0 (compatible; MATHOM/",
                env!("CARGO_PKG_VERSION"),
                "; +https://github.com/shikoko/mathom)"
            ))
            .build()
            .expect("the HTTP client builds");
        Maker {
            dir: dir.to_path_buf(),
            incoming,
            settings: Mutex::new(settings),
            http,
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    fn save(&self, next: Settings) -> Result<Settings, String> {
        let mut settings = self
            .settings
            .lock()
            .map_err(|_| "The 3D maker's settings are busy. Restart MATHOM.".to_string())?;
        let text = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
        fs::write(self.dir.join(FILE), text)
            .map_err(|e| format!("Couldn't save the 3D maker's settings: {e}"))?;
        *settings = next.clone();
        Ok(next)
    }

    /// Tripo's key, from the system's store or the file.
    pub fn key(&self) -> Result<String, String> {
        let kept = self
            .settings()
            .key
            .map(|k| k.kept)
            .ok_or("There's no key for Tripo yet. Add one in Settings › AI assistant.")?;
        keys::load(&self.dir, KEY, kept)
    }
}

/// Reads an answer's body, at most `most` bytes; `what` names it if it's bigger.
pub(crate) async fn read_capped(
    mut response: Response,
    most: u64,
    what: &str,
) -> Result<Vec<u8>, String> {
    if response.content_length().is_some_and(|n| n > most) {
        return Err(format!("{what} is too big."));
    }
    let mut out = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("{what} stopped coming: {e}"))?
    {
        out.extend_from_slice(&chunk);
        if out.len() as u64 > most {
            return Err(format!("{what} is too big."));
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn maker(state: State<'_, Maker>) -> Settings {
    state.settings()
}

/// Checks a key by asking for its account's credits (free), then saves it.
#[tauri::command]
pub async fn save_maker_key(state: State<'_, Maker>, key: String) -> Result<Check, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Paste a key first.".into());
    }
    let balance = tripo::balance(&state.http, key).await?;
    let kept = keys::save(&state.dir, KEY, key)?;
    let settings = state.save(Settings {
        key: Some(KeyInfo {
            hint: keys::hint(key),
            kept,
        }),
    })?;
    Ok(Check {
        settings,
        credits: balance.credits,
    })
}

/// The credits left on the saved key's account (asking is free).
#[tauri::command]
pub async fn maker_credits(state: State<'_, Maker>) -> Result<f64, String> {
    let key = state.key()?;
    Ok(tripo::balance(&state.http, &key).await?.credits)
}

#[tauri::command]
pub fn forget_maker_key(state: State<'_, Maker>) -> Result<Settings, String> {
    keys::forget(&state.dir, KEY)?;
    state.save(Settings::default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keys::Kept;

    #[test]
    fn settings_read_back_as_saved() {
        let dir = tempfile::tempdir().unwrap();
        let maker = Maker::new(dir.path(), dir.path().join("incoming"));
        assert_eq!(maker.settings(), Settings::default());
        let key = Some(KeyInfo {
            hint: "tsk_abcd…wxyz".into(),
            kept: Kept::System,
        });
        maker.save(Settings { key: key.clone() }).unwrap();
        let again = Maker::new(dir.path(), dir.path().join("incoming"));
        assert_eq!(again.settings().key, key);
        assert!(
            Maker::new(&dir.path().join("none"), PathBuf::new())
                .key()
                .is_err()
        );
    }
}
