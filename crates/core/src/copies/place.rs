//! Where copies are kept. Today that's a folder: one a cloud drive's app keeps
//! in step (Google Drive, OneDrive, Dropbox, iCloud), a USB disk or a network
//! share. Every file is written whole under a temporary name and then renamed,
//! and nothing is ever changed in place, so a drive's app never uploads half a
//! file and two computers never write the same one.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::store::new_id;
use crate::{Error, Result};

/// The folder MATHOM makes inside the one you pick. Each library has its own
/// folder in it, named by the library's id.
pub const ROOT: &str = "MATHOM";

/// What a folder holds, as listed.
#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub modified: Option<SystemTime>,
}

/// A library's folder of copies. Paths are relative to it, always with `/`.
#[derive(Debug, Clone)]
pub struct Folder {
    dir: PathBuf,
}

/// Files still being written end with this, and are never read.
const WRITING: &str = ".writing";

impl Folder {
    /// The folder for `library` inside the folder `picked`.
    pub fn for_library(picked: &Path, library: &str) -> Folder {
        Folder {
            dir: picked.join(ROOT).join(library),
        }
    }

    /// A library's folder as it is, found by looking.
    pub fn at(dir: PathBuf) -> Folder {
        Folder { dir }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path(&self, relative: &str) -> PathBuf {
        relative
            .split('/')
            .fold(self.dir.clone(), |path, part| path.join(part))
    }

    /// A small file whole, or `None` when it isn't there.
    pub fn read(&self, relative: &str) -> Result<Option<Vec<u8>>> {
        match fs::read(self.path(relative)) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(self.failed(e)),
        }
    }

    /// A file to read bit by bit.
    pub fn open(&self, relative: &str) -> Result<impl Read + use<>> {
        fs::File::open(self.path(relative))
            .map(io::BufReader::new)
            .map_err(|e| self.failed(e))
    }

    /// Writes a small file whole.
    pub fn write(&self, relative: &str, bytes: &[u8]) -> Result<()> {
        self.write_with(relative, &mut |out| {
            out.write_all(bytes).map_err(Error::from)
        })
    }

    /// Writes a file from what `fill` writes, under a temporary name, then
    /// gives it its own.
    pub fn write_with(
        &self,
        relative: &str,
        fill: &mut dyn FnMut(&mut dyn Write) -> Result<()>,
    ) -> Result<()> {
        let path = self.path(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| self.failed(e))?;
        }
        let writing = path.with_file_name(format!(
            "{}.{}{WRITING}",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("file"),
            &new_id()[24..]
        ));
        let written = (|| {
            let mut out = io::BufWriter::new(fs::File::create(&writing)?);
            fill(&mut out)?;
            let file = out.into_inner().map_err(|e| e.into_error())?;
            file.sync_all()?;
            fs::rename(&writing, &path)?;
            Ok(())
        })();
        if written.is_err() {
            let _ = fs::remove_file(&writing);
        }
        written.map_err(|e: Error| match e {
            Error::Io(e) => self.failed(e),
            other => other,
        })
    }

    pub fn exists(&self, relative: &str) -> bool {
        self.path(relative).is_file()
    }

    /// The files in a folder, without ones still being written. A folder
    /// that isn't there holds nothing.
    pub fn list(&self, relative: &str) -> Result<Vec<Entry>> {
        let entries = match fs::read_dir(self.path(relative)) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(self.failed(e)),
        };
        let mut found = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|e| self.failed(e))?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.ends_with(WRITING) || name.starts_with('.') {
                continue;
            }
            let meta = entry.metadata().ok();
            found.push(Entry {
                name,
                size: meta.as_ref().map_or(0, |m| m.len()),
                modified: meta.and_then(|m| m.modified().ok()),
            });
        }
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }

    pub fn delete(&self, relative: &str) -> Result<()> {
        match fs::remove_file(self.path(relative)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(self.failed(e)),
        }
    }

    /// Something went wrong with the folder: say which, in words.
    fn failed(&self, error: io::Error) -> Error {
        Error::invalid(format!(
            "Couldn't reach the backup folder {}: {error}",
            self.dir.display()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_whole_files_and_lists_them() {
        let dir = tempfile::tempdir().unwrap();
        let folder = Folder::for_library(dir.path(), "lib-1");
        folder.write("copies/a.copy", b"one").unwrap();
        assert_eq!(folder.read("copies/a.copy").unwrap().unwrap(), b"one");
        assert!(folder.read("copies/none").unwrap().is_none());
        assert!(dir.path().join("MATHOM/lib-1/copies/a.copy").is_file());

        // A write that fails leaves nothing behind, not even its temporary file.
        let failed = folder.write_with("copies/b.copy", &mut |out| {
            out.write_all(b"half")?;
            Err(Error::invalid("cut short"))
        });
        assert!(failed.is_err());
        let names: Vec<String> = folder
            .list("copies")
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["a.copy"]);
        assert!(folder.list("nothing-here").unwrap().is_empty());

        folder.delete("copies/a.copy").unwrap();
        folder.delete("copies/a.copy").unwrap();
        assert!(!folder.exists("copies/a.copy"));
    }
}
