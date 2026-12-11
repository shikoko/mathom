//! The `windows` crate the app and its setup use (Windows Hello, Credential
//! Manager, snap layouts) is the version Tauri uses, so there's one copy of
//! it to build. Dependabot leaves its major versions alone
//! (`.github/dependabot.yml`), so when an update to Tauri brings a new one,
//! this fails until the app follows.

use std::fs;
use std::path::Path;

/// The versions of `name` in the lockfile.
fn versions(lock: &str, name: &str) -> Vec<String> {
    let wanted = format!("name = \"{name}\"");
    lock.split("[[package]]")
        .filter(|package| package.lines().any(|line| line == wanted))
        .filter_map(|package| {
            let version = package
                .lines()
                .find_map(|line| line.strip_prefix("version = "))?;
            Some(version.trim_matches('"').to_owned())
        })
        .collect()
}

#[test]
fn one_windows_crate() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../Cargo.lock");
    let lock = fs::read_to_string(path).expect("Cargo.lock");
    let found = versions(&lock, "windows");
    assert_eq!(
        found.len(),
        1,
        "Cargo.lock has windows {}. Move `windows` in src-tauri/Cargo.toml and \
         src-tauri/setup/Cargo.toml to the version Tauri uses, and \
         `windows-registry` in the setup to the one from the same release.",
        found.join(" and "),
    );
}

#[test]
fn reads_every_version_of_a_crate() {
    let lock = "[[package]]\nname = \"windows\"\nversion = \"0.62.2\"\n\n\
                [[package]]\nname = \"windows-core\"\nversion = \"0.62.2\"\n\n\
                [[package]]\nname = \"windows\"\nversion = \"0.101.0\"\n";
    assert_eq!(versions(lock, "windows"), ["0.62.2", "0.101.0"]);
    assert!(versions(lock, "tauri").is_empty());
}
