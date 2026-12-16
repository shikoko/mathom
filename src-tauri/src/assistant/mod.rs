//! The assistant: an AI that looks at photos, receipts and manuals and
//! suggests items for the person to check. It runs on this computer through
//! Ollama, or with a provider the person brings their own key for. What it's
//! set to lives in `assistant.json` in the data folder; keys live in the
//! system's store for secrets (see `keys`).

pub mod asking;
pub mod boxes;
pub mod ollama;
pub mod papers;
pub mod providers;
pub mod reading;
pub mod scan;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;
use tokio::sync::Semaphore;
use ts_rs::TS;

use crate::keys::{self, Kept};

/// Where the assistant runs: on this computer through Ollama, or with a
/// provider.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, TS)]
#[serde(rename_all = "lowercase")]
#[ts(rename = "ProviderId")]
pub enum Provider {
    Ollama,
    Anthropic,
    Openai,
    Gemini,
}

impl Provider {
    pub fn id(self) -> &'static str {
        match self {
            Provider::Ollama => "ollama",
            Provider::Anthropic => "anthropic",
            Provider::Openai => "openai",
            Provider::Gemini => "gemini",
        }
    }

    /// Who runs it, as people know them.
    pub fn maker(self) -> &'static str {
        match self {
            Provider::Ollama => "Ollama",
            Provider::Anthropic => "Anthropic",
            Provider::Openai => "OpenAI",
            Provider::Gemini => "Google",
        }
    }
}

/// What's saved in `assistant.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(rename = "AssistantSettings")]
pub struct Settings {
    pub on: bool,
    pub provider: Option<Provider>,
    pub model: Option<String>,
    /// The saved keys: a hint of each, and where it was put.
    pub keys: BTreeMap<Provider, KeyInfo>,
}

/// A saved key: enough of it to tell it apart, and where it's kept.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
#[serde(rename_all = "camelCase")]
pub struct KeyInfo {
    pub hint: String,
    pub kept: Kept,
}

pub struct Assistant {
    dir: PathBuf,
    settings: Mutex<Settings>,
    stop_download: AtomicBool,
    http: Client,
    /// Scans take turns, two at a time: enough to keep a provider busy
    /// without making Ollama juggle photos on one graphics card.
    turns: Semaphore,
}

impl Assistant {
    pub fn new(dir: &Path) -> Self {
        let settings = fs::read_to_string(dir.join(FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        install_crypto();
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .user_agent(concat!("MATHOM/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("the HTTP client builds");
        Assistant {
            dir: dir.to_path_buf(),
            settings: Mutex::new(settings),
            stop_download: AtomicBool::new(false),
            http,
            turns: Semaphore::new(2),
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Changes the settings and saves them, or leaves them as they were.
    fn change(
        &self,
        f: impl FnOnce(&mut Settings) -> Result<(), String>,
    ) -> Result<Settings, String> {
        let mut settings = self
            .settings
            .lock()
            .map_err(|_| "The assistant's settings are busy. Restart MATHOM.".to_string())?;
        let mut next = settings.clone();
        f(&mut next)?;
        let text = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
        fs::write(self.dir.join(FILE), text)
            .map_err(|e| format!("Couldn't save the assistant's settings: {e}"))?;
        *settings = next.clone();
        Ok(next)
    }

    /// The key for a provider, from the system's store or the file.
    pub fn key(&self, provider: Provider) -> Result<String, String> {
        let kept = self
            .settings()
            .keys
            .get(&provider)
            .map(|k| k.kept)
            .ok_or_else(|| {
                format!(
                    "There's no key for {} yet. Add one in Settings.",
                    provider.maker()
                )
            })?;
        keys::load(&self.dir, provider.id(), kept)
    }
}

const FILE: &str = "assistant.json";

/// The assistant and the updater both reach the web over rustls, which needs
/// one set of cryptography for the whole app. It's *ring*, as the updater
/// uses, which builds on every platform MATHOM ships for without extra tools;
/// rustls marks it deprecated only for lacking post-quantum key exchange.
pub(crate) fn install_crypto() {
    #[allow(deprecated)]
    let provider = rustls::crypto::ring::default_provider();
    let _ = provider.install_default();
}

#[tauri::command]
pub fn assistant(state: State<'_, Assistant>) -> Settings {
    state.settings()
}

/// Where a key saved now would be kept, so Settings can say so before it's saved.
#[tauri::command]
pub async fn key_store() -> Kept {
    tauri::async_runtime::spawn_blocking(keys::would_keep)
        .await
        .unwrap_or(Kept::System)
}

#[tauri::command]
pub async fn ollama_status(state: State<'_, Assistant>) -> Result<ollama::Status, String> {
    Ok(ollama::status(&state.http).await)
}

#[tauri::command]
pub async fn ollama_download(
    state: State<'_, Assistant>,
    model: String,
    progress: Channel<ollama::Progress>,
) -> Result<(), String> {
    state.stop_download.store(false, Ordering::Relaxed);
    ollama::pull(&state.http, &model, &state.stop_download, |p| {
        let _ = progress.send(p);
    })
    .await
}

#[tauri::command]
pub fn ollama_stop_download(state: State<'_, Assistant>) {
    state.stop_download.store(true, Ordering::Relaxed);
}

/// Checks a key for free, without saving it. Returns the models it can use.
#[tauri::command]
pub async fn check_key(
    state: State<'_, Assistant>,
    provider: Provider,
    key: String,
) -> Result<Vec<String>, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Paste a key first.".into());
    }
    providers::list_models(&state.http, provider, key).await
}

/// Turns the assistant on with a provider and model, saving the key first
/// when one is given.
#[tauri::command]
pub async fn turn_on_assistant(
    state: State<'_, Assistant>,
    provider: Provider,
    model: String,
    key: Option<String>,
) -> Result<Settings, String> {
    let saved = match key.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        Some(key) if provider != Provider::Ollama => {
            let kept = keys::save(&state.dir, provider.id(), key)?;
            Some(KeyInfo {
                hint: keys::hint(key),
                kept,
            })
        }
        _ => None,
    };
    state.change(|s| {
        if let Some(info) = saved {
            s.keys.insert(provider, info);
        }
        if provider != Provider::Ollama && !s.keys.contains_key(&provider) {
            return Err(format!("Add a key for {} first.", provider.maker()));
        }
        s.on = true;
        s.provider = Some(provider);
        s.model = Some(model);
        Ok(())
    })
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    pub on: Option<bool>,
    pub model: Option<String>,
}

/// Turns the assistant on or off, or picks another model from the same provider.
#[tauri::command]
pub fn set_assistant(state: State<'_, Assistant>, changes: Changes) -> Result<Settings, String> {
    state.change(|s| {
        if let Some(on) = changes.on {
            if on && s.provider.is_none() {
                return Err("Pick where the assistant runs first.".into());
            }
            s.on = on;
        }
        if let Some(model) = changes.model {
            s.model = Some(model);
        }
        Ok(())
    })
}

/// Takes a provider's key out of the system's store. The assistant turns off
/// if it was using it.
#[tauri::command]
pub fn forget_key(state: State<'_, Assistant>, provider: Provider) -> Result<Settings, String> {
    keys::forget(&state.dir, provider.id())?;
    state.change(|s| {
        s.keys.remove(&provider);
        if s.provider == Some(provider) {
            s.on = false;
            s.provider = None;
            s.model = None;
        }
        Ok(())
    })
}

#[derive(Serialize, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "AssistantTest")]
pub struct Test {
    pub model: String,
    pub millis: u64,
}

/// Checks, for free, that the assistant can reach its model.
#[tauri::command]
pub async fn test_assistant(state: State<'_, Assistant>) -> Result<Test, String> {
    let settings = state.settings();
    let (Some(provider), Some(model)) = (settings.provider, settings.model) else {
        return Err("Pick where the assistant runs first.".into());
    };
    let started = Instant::now();
    if provider == Provider::Ollama {
        ollama::show(&state.http, &model).await?;
    } else {
        let key = state.key(provider)?;
        providers::check_model(&state.http, provider, &key, &model).await?;
    }
    Ok(Test {
        model,
        millis: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_read_back_as_saved() {
        let mut settings = Settings {
            on: true,
            provider: Some(Provider::Anthropic),
            model: Some("claude-sonnet-5-5".into()),
            ..Default::default()
        };
        settings.keys.insert(
            Provider::Anthropic,
            KeyInfo {
                hint: "sk-ant-a…7Fq2".into(),
                kept: Kept::System,
            },
        );
        let text = serde_json::to_string(&settings).unwrap();
        assert!(text.contains(r#""provider":"anthropic""#), "{text}");
        assert!(
            text.contains(r#""keys":{"anthropic":{"hint":"sk-ant-a…7Fq2","kept":"system"}}"#),
            "{text}"
        );
        assert_eq!(serde_json::from_str::<Settings>(&text).unwrap(), settings);
    }

    #[test]
    fn keys_saved_as_in_the_keychain_are_in_the_systems_store() {
        let text = r#"{"keys":{"openai":{"hint":"sk-proj-…a1b2","kept":"keychain"}}}"#;
        let settings: Settings = serde_json::from_str(text).unwrap();
        assert_eq!(settings.keys[&Provider::Openai].kept, Kept::System);
    }

    #[test]
    fn missing_settings_mean_off() {
        assert_eq!(
            serde_json::from_str::<Settings>("{}").unwrap(),
            Settings::default()
        );
        let dir = tempfile::tempdir().unwrap();
        assert!(!Assistant::new(dir.path()).settings().on);
    }

    #[test]
    fn changes_are_saved_and_a_failed_one_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let assistant = Assistant::new(dir.path());
        assistant
            .change(|s| {
                s.on = true;
                s.provider = Some(Provider::Ollama);
                s.model = Some("qwen3-vl:8b".into());
                Ok(())
            })
            .unwrap();
        assert!(
            assistant
                .change(|s| {
                    s.on = false;
                    Err("no".into())
                })
                .is_err()
        );
        assert!(assistant.settings().on);
        let again = Assistant::new(dir.path()).settings();
        assert_eq!(again.model.as_deref(), Some("qwen3-vl:8b"));
    }
}
