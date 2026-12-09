//! Words that depend on the system MATHOM runs on, for the messages the Rust
//! side writes. The UI takes its words from `src/lib/platform.ts`; a test
//! here keeps the two saying the same thing.

/// Which of each `[mac, windows, linux]` list is this build's.
const THIS: usize = if cfg!(target_os = "macos") {
    0
} else if cfg!(windows) {
    1
} else {
    2
};

/// Where API keys are kept on each system, after "in". The `keyring` crate
/// puts them in the Keychain on macOS, Credential Manager on Windows and the
/// Secret Service (GNOME Keyring, KWallet, KeePassXC) on Linux.
const KEY_STORES: [&str; 3] = [
    "your Mac's keychain",
    "Windows Credential Manager",
    "your desktop's keyring",
];

/// Where API keys are kept on this system, after "in".
pub const KEY_STORE: &str = KEY_STORES[THIS];

/// The system's own way to open the vault with a face, a fingerprint or a
/// PIN, where MATHOM can use one. Touch ID needs a signed Mac app.
const DEVICE_UNLOCKS: [Option<&str>; 3] = [None, Some("Windows Hello"), None];

/// This system's device unlock, if MATHOM can use one.
#[cfg_attr(not(windows), allow(dead_code))]
pub const DEVICE_UNLOCK: Option<&str> = DEVICE_UNLOCKS[THIS];

#[cfg(test)]
mod tests {
    use super::*;

    /// The words platform.ts gives a system: its block in `WORDS`.
    fn ui_words(os: &str) -> &'static str {
        let ui = include_str!("../../src/lib/platform.ts");
        let words = &ui[ui.find("const WORDS").expect("platform.ts has WORDS")..];
        let start = words
            .find(&format!("\n  {os}: {{"))
            .unwrap_or_else(|| panic!("platform.ts has words for {os}"));
        let block = &words[start..];
        &block[..block.find("\n  },").expect("its words end")]
    }

    #[test]
    fn says_what_the_ui_says() {
        for (i, os) in ["mac", "windows", "linux"].into_iter().enumerate() {
            let ui = ui_words(os);
            let store = format!(r#"keyStore: "{}","#, KEY_STORES[i]);
            assert!(
                ui.contains(&store),
                "platform.ts should say `{store}` for {os}"
            );
            let unlock = match DEVICE_UNLOCKS[i] {
                Some(name) => format!(r#"deviceUnlock: "{name}","#),
                None => "deviceUnlock: null,".to_string(),
            };
            assert!(
                ui.contains(&unlock),
                "platform.ts should say `{unlock}` for {os}"
            );
        }
    }
}
