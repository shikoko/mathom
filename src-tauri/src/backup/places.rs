//! Places a backup can go that MATHOM finds by itself: the folders cloud
//! drives keep in step (Google Drive, OneDrive, Dropbox, iCloud Drive) and
//! disks plugged in. Any other folder can be picked by hand.

use std::path::{Path, PathBuf};

use serde::Serialize;
use ts_rs::TS;

/// A folder offered for backups.
#[derive(Serialize, Clone, Debug, PartialEq, Eq, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "BackupPlace")]
pub struct Place {
    /// "Google Drive", or a disk's name.
    pub name: String,
    pub path: String,
    /// A cloud drive keeps it in step; otherwise it's a disk.
    pub cloud: bool,
}

/// The cloud drives' folders and disks on this computer.
pub fn found() -> Vec<Place> {
    let mut places = Vec::new();
    let home = dirs::home_dir().unwrap_or_default();
    let cloud = |name: &str, path: PathBuf| Place {
        name: name.to_string(),
        path: path.display().to_string(),
        cloud: true,
    };

    #[cfg(windows)]
    {
        // Drive for desktop shows My Drive on a drive letter of its own.
        for letter in b'D'..=b'Z' {
            let drive = PathBuf::from(format!("{}:\\", letter as char));
            let mine = drive.join("My Drive");
            if mine.is_dir() {
                places.push(cloud("Google Drive", mine));
            }
        }
        for (variable, name) in [
            ("OneDriveConsumer", "OneDrive"),
            ("OneDriveCommercial", "OneDrive"),
        ] {
            if let Some(dir) = std::env::var_os(variable)
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
            {
                places.push(cloud(name, dir));
            }
        }
        if let Some(dir) = std::env::var_os("OneDrive")
            .map(PathBuf::from)
            .filter(|p| p.is_dir())
        {
            places.push(cloud("OneDrive", dir));
        }
        places.push(cloud("iCloud Drive", home.join("iCloudDrive")));
        places.push(cloud("Dropbox", home.join("Dropbox")));
    }

    #[cfg(target_os = "macos")]
    {
        // Cloud drives live in CloudStorage now, one folder per account.
        if let Ok(entries) = std::fs::read_dir(home.join("Library/CloudStorage")) {
            for entry in entries.flatten() {
                let folder = entry.file_name().to_string_lossy().into_owned();
                let path = entry.path();
                if folder.starts_with("GoogleDrive") {
                    places.push(cloud("Google Drive", path.join("My Drive")));
                } else if folder.starts_with("OneDrive") {
                    places.push(cloud("OneDrive", path));
                } else if folder.starts_with("Dropbox") {
                    places.push(cloud("Dropbox", path));
                }
            }
        }
        places.push(cloud(
            "iCloud Drive",
            home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        ));
        places.push(cloud("Dropbox", home.join("Dropbox")));
        disks(Path::new("/Volumes"), &mut places);
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        places.push(cloud("Dropbox", home.join("Dropbox")));
        let user = std::env::var("USER").unwrap_or_default();
        disks(&Path::new("/media").join(&user), &mut places);
        disks(&Path::new("/run/media").join(&user), &mut places);
    }

    places.retain(|p| Path::new(&p.path).is_dir());
    let mut seen = std::collections::HashSet::new();
    places.retain(|p| seen.insert(p.path.clone()));
    places
}

/// Each disk mounted in `dir`, skipping the one the system runs from.
#[cfg(unix)]
fn disks(dir: &Path, into: &mut Vec<Place>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let system = std::fs::canonicalize(&path).is_ok_and(|real| real == Path::new("/"));
        if path.is_dir() && !system {
            into.push(Place {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: path.display().to_string(),
                cloud: false,
            });
        }
    }
}

/// The cloud drive that keeps `folder` in step, if it's one MATHOM knows.
pub fn service_of(folder: &str, places: &[Place]) -> Option<String> {
    places
        .iter()
        .filter(|p| p.cloud && Path::new(folder).starts_with(&p.path))
        .map(|p| p.name.clone())
        .next()
}

/// This computer's name, as the system shows it.
pub fn computer_name() -> String {
    #[cfg(windows)]
    let name = std::env::var("COMPUTERNAME").ok();
    #[cfg(target_os = "macos")]
    let name = std::process::Command::new("scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok());
    #[cfg(all(unix, not(target_os = "macos")))]
    let name = std::fs::read_to_string("/etc/hostname").ok();
    name.map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "This computer".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_drive_a_folder_is_in() {
        let places = vec![
            Place {
                name: "Dropbox".into(),
                path: "/home/sam/Dropbox".into(),
                cloud: true,
            },
            Place {
                name: "BACKUP".into(),
                path: "/media/sam/BACKUP".into(),
                cloud: false,
            },
        ];
        assert_eq!(
            service_of("/home/sam/Dropbox/Backups", &places).as_deref(),
            Some("Dropbox")
        );
        assert_eq!(service_of("/home/sam/Dropboxes", &places), None);
        assert_eq!(service_of("/media/sam/BACKUP", &places), None);
        assert!(!computer_name().is_empty());
    }
}
