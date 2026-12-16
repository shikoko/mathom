//! Secrets: API keys for the assistant's providers, and the backup key.
//! They're kept in the system's own store for secrets (the Keychain on macOS, Credential Manager on Windows,
//! the Secret Service on Linux), never in the library. A computer without
//! one, like a Linux desktop with no keyring running, keeps them in a file in
//! the data folder that only the person can read. Settings says which, in
//! the words for this system (`crate::platform`).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::platform::KEY_STORE;

/// The backup key's name, beside the providers'.
pub const BACKUP: &str = "backup";

/// Where a release keeps its keys. The uninstall window deletes them from there too, when it
/// deletes the library (src-tauri/setup).
const SERVICE_RELEASE: &str = "io.github.shikoko.mathom";

/// Debug builds keep their keys apart, like their library.
const SERVICE: &str = if cfg!(debug_assertions) {
    "io.github.shikoko.mathom.dev"
} else {
    SERVICE_RELEASE
};

/// Where a key was put.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(rename = "KeyStore")]
pub enum Kept {
    /// The system's store: Keychain, Credential Manager or the Secret Service.
    /// Settings saved before it had this name call it "keychain".
    #[serde(alias = "keychain")]
    System,
    /// `keys.json` in the data folder.
    File,
}

/// Where a key saved now would go: the system's store if it answers, else the
/// file. Asking for a key that isn't there shows no prompt on any system.
pub fn would_keep() -> Kept {
    match entry(PROBE).and_then(|e| e.get_password()) {
        Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => Kept::File,
        _ => Kept::System,
    }
}

/// The name asked for by `would_keep`, which is never saved.
const PROBE: &str = "probe";

/// Puts a key in the system's store, or in the file when there's none.
pub fn save(dir: &Path, name: &str, key: &str) -> Result<Kept, String> {
    match entry(name).and_then(|e| e.set_password(key)) {
        Ok(()) => {
            // An older copy in the file would win nothing, so take it out.
            let _ = write_file(dir, name, None);
            Ok(Kept::System)
        }
        Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => {
            write_file(dir, name, Some(key)).map(|()| Kept::File)
        }
        Err(e) => Err(format!("Couldn't save the key in {KEY_STORE}: {e}")),
    }
}

/// The saved key, from wherever it was kept.
pub fn load(dir: &Path, name: &str, kept: Kept) -> Result<String, String> {
    match kept {
        Kept::System => entry(name)
            .and_then(|e| e.get_password())
            .map_err(|e| format!("Couldn't read the key from {KEY_STORE}: {e}")),
        Kept::File => read_file(dir)?
            .remove(name)
            .ok_or_else(|| "The saved key is missing. Add it again in Settings.".to_string()),
    }
}

/// Takes a key out of the system's store and the file.
pub fn forget(dir: &Path, name: &str) -> Result<(), String> {
    match entry(name).and_then(|e| e.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        // No store at all: the key can only be in the file.
        Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => {}
        Err(e) => {
            return Err(format!("Couldn't remove the key from {KEY_STORE}: {e}"));
        }
    }
    write_file(dir, name, None)
}

/// "sk-ant-api03-…7Fq2": enough to tell keys apart, not enough to use one.
pub fn hint(key: &str) -> String {
    let chars: Vec<char> = key.trim().chars().collect();
    if chars.len() <= 12 {
        return "•".repeat(chars.len().max(4));
    }
    let head: String = chars[..chars.len().min(12) - 4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}…{tail}")
}

fn entry(name: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, name)
}

fn file(dir: &Path) -> PathBuf {
    dir.join("keys.json")
}

fn read_file(dir: &Path) -> Result<BTreeMap<String, String>, String> {
    match fs::read_to_string(file(dir)) {
        Ok(text) => {
            serde_json::from_str(&text).map_err(|e| format!("Couldn't read the saved keys: {e}"))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(format!("Couldn't read the saved keys: {e}")),
    }
}

fn write_file(dir: &Path, name: &str, key: Option<&str>) -> Result<(), String> {
    let mut keys = read_file(dir)?;
    let changed = match key {
        Some(key) => keys.insert(name.into(), key.into()).as_deref() != Some(key),
        None => keys.remove(name).is_some(),
    };
    if !changed {
        return Ok(());
    }
    let path = file(dir);
    if keys.is_empty() {
        return fs::remove_file(&path)
            .or_else(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    Ok(())
                } else {
                    Err(e)
                }
            })
            .map_err(|e| format!("Couldn't remove the saved key: {e}"));
    }
    let text = serde_json::to_string_pretty(&keys).map_err(|e| e.to_string())?;
    write_private(&path, &text).map_err(|e| format!("Couldn't save the key: {e}"))
}

/// Writes a file only its owner can read.
fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)?;
        f.write_all(text.as_bytes())
    }
    #[cfg(not(unix))]
    {
        fs::write(path, text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::assistant::Provider;

    /// Deleting the library from the uninstall window (src-tauri/setup) deletes the keys
    /// saved for each provider and the backup's, and the vault's Windows Hello key, by these
    /// names.
    #[test]
    fn the_uninstall_window_deletes_every_saved_key() {
        let setup = include_str!("../setup/src/main.rs");
        let names = setup
            .lines()
            .find(|line| line.contains("const KEY_NAMES"))
            .expect("the setup lists the keys it deletes");
        for provider in [
            Provider::Ollama,
            Provider::Anthropic,
            Provider::Openai,
            Provider::Gemini,
        ] {
            // A new provider stops this compiling until it's in the list above, and the
            // setup's.
            match provider {
                Provider::Ollama | Provider::Anthropic | Provider::Openai | Provider::Gemini => {}
            }
            assert!(
                names.contains(&format!("\"{}\"", provider.id())),
                "the setup doesn't delete the {} key",
                provider.id()
            );
        }
        assert!(
            names.contains(&format!("\"{BACKUP}\"")),
            "the setup doesn't delete the backup key"
        );
        assert!(setup.contains(&format!("const APP_ID: &str = \"{}\";", SERVICE_RELEASE)));
        let hello = include_str!("vault/hello.rs");
        assert!(hello.contains("const CREDENTIAL: &str = \"MATHOM vault\";"));
        assert!(setup.contains("const HELLO_KEY: &str = \"MATHOM vault\";"));
    }

    #[test]
    fn hints_show_the_start_and_the_last_four() {
        assert_eq!(hint("sk-ant-api03-Qm4abcdefghij7Fq2"), "sk-ant-a…7Fq2");
        assert_eq!(hint("  AIzaSyD-0123456789wxyz "), "AIzaSyD-…wxyz");
        assert_eq!(hint("short"), "•••••");
        assert_eq!(hint(""), "••••");
    }

    #[test]
    fn the_file_keeps_keys_by_provider_and_goes_when_empty() {
        let dir = tempfile::tempdir().unwrap();
        write_file(dir.path(), Provider::Anthropic.id(), Some("sk-one")).unwrap();
        write_file(dir.path(), Provider::Openai.id(), Some("sk-two")).unwrap();
        assert_eq!(
            load(dir.path(), Provider::Anthropic.id(), Kept::File).unwrap(),
            "sk-one"
        );
        assert_eq!(
            load(dir.path(), Provider::Openai.id(), Kept::File).unwrap(),
            "sk-two"
        );
        write_file(dir.path(), Provider::Anthropic.id(), None).unwrap();
        assert!(load(dir.path(), Provider::Anthropic.id(), Kept::File).is_err());
        write_file(dir.path(), Provider::Openai.id(), None).unwrap();
        assert!(!file(dir.path()).exists());
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_only_for_its_owner() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        write_file(dir.path(), Provider::Gemini.id(), Some("AIza-key")).unwrap();
        let mode = fs::metadata(file(dir.path())).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
