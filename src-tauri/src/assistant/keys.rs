//! API keys for the assistant's providers. They're kept in the system's
//! keychain (Keychain on macOS, Credential Manager on Windows, the Secret
//! Service on Linux), never in the library. A computer with no keychain, like
//! some Linux desktops, keeps them in a file in the data folder that only the
//! person can read, and the Settings page says so.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::Provider;

/// Debug builds keep their keys apart, like their library.
const SERVICE: &str = if cfg!(debug_assertions) {
    "io.github.shikoko.mathom.dev"
} else {
    "io.github.shikoko.mathom"
};

/// Where a key was put.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kept {
    Keychain,
    File,
}

/// Puts a key in the keychain, or in the file when there's no keychain.
pub fn save(dir: &Path, provider: Provider, key: &str) -> Result<Kept, String> {
    match entry(provider).and_then(|e| e.set_password(key)) {
        Ok(()) => {
            // An older copy in the file would win nothing, so take it out.
            let _ = write_file(dir, provider, None);
            Ok(Kept::Keychain)
        }
        Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => {
            write_file(dir, provider, Some(key)).map(|()| Kept::File)
        }
        Err(e) => Err(format!(
            "Couldn't save the key in your system's keychain: {e}"
        )),
    }
}

/// The saved key, from wherever it was kept.
pub fn load(dir: &Path, provider: Provider, kept: Kept) -> Result<String, String> {
    match kept {
        Kept::Keychain => entry(provider)
            .and_then(|e| e.get_password())
            .map_err(|e| format!("Couldn't read the key from your system's keychain: {e}")),
        Kept::File => read_file(dir)?
            .remove(provider.id())
            .ok_or_else(|| "The saved key is missing. Add it again in Settings.".to_string()),
    }
}

/// Takes a key out of the keychain and the file.
pub fn forget(dir: &Path, provider: Provider) -> Result<(), String> {
    match entry(provider).and_then(|e| e.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        // No keychain at all: the key can only be in the file.
        Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => {}
        Err(e) => {
            return Err(format!(
                "Couldn't remove the key from your system's keychain: {e}"
            ));
        }
    }
    write_file(dir, provider, None)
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

fn entry(provider: Provider) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, provider.id())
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

fn write_file(dir: &Path, provider: Provider, key: Option<&str>) -> Result<(), String> {
    let mut keys = read_file(dir)?;
    let changed = match key {
        Some(key) => keys.insert(provider.id().into(), key.into()).as_deref() != Some(key),
        None => keys.remove(provider.id()).is_some(),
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
        write_file(dir.path(), Provider::Anthropic, Some("sk-one")).unwrap();
        write_file(dir.path(), Provider::Openai, Some("sk-two")).unwrap();
        assert_eq!(
            load(dir.path(), Provider::Anthropic, Kept::File).unwrap(),
            "sk-one"
        );
        assert_eq!(
            load(dir.path(), Provider::Openai, Kept::File).unwrap(),
            "sk-two"
        );
        write_file(dir.path(), Provider::Anthropic, None).unwrap();
        assert!(load(dir.path(), Provider::Anthropic, Kept::File).is_err());
        write_file(dir.path(), Provider::Openai, None).unwrap();
        assert!(!file(dir.path()).exists());
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_only_for_its_owner() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        write_file(dir.path(), Provider::Gemini, Some("AIza-key")).unwrap();
        let mode = fs::metadata(file(dir.path())).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
