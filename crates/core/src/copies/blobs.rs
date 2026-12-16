//! A file's contents in a backup. Each is named by a keyed hash of what's in
//! it, so a photo is kept once however many copies hold it, and the name says
//! nothing to anyone without the key. It's sealed in pieces of 1 MiB, so a big
//! 3D scan never has to fit in memory. Each piece is sealed with its place in
//! the file and whether it's the last, so pieces can't be dropped, swapped or
//! cut off without opening failing.

use std::io::{Read, Write};

use blake2::Blake2bMac;
use blake2::digest::consts::U32;
use blake2::digest::{KeyInit, Mac};

use crate::crypto::{self, Secret};
use crate::{Error, Result};

const PIECE: usize = 1 << 20;
/// A sealed piece is the piece plus its nonce and tag.
const SEALED_MAX: usize = PIECE + 24 + 16;

type Hasher = Blake2bMac<U32>;

/// The two keys a backup works with, both from its one key: one seals, the
/// other names contents.
pub struct Keys {
    pub(crate) seal: Secret,
    names: Secret,
}

impl Keys {
    pub fn new(key: Secret) -> Keys {
        let names = keyed(key.bytes(), &mut b"mathom backup names".as_slice())
            .map(|(bytes, _)| Secret::from_bytes(bytes))
            .expect("hashing a few bytes in memory can't fail");
        Keys { seal: key, names }
    }

    /// The backup's one key, which both come from.
    pub fn key(&self) -> &Secret {
        &self.seal
    }

    /// What a file's contents are called in the backup, and its size.
    pub fn name(&self, contents: &mut dyn Read) -> Result<(String, u64)> {
        let (hash, size) = keyed(self.names.bytes(), contents)?;
        Ok((hex(&hash), size))
    }
}

fn keyed(key: &[u8], contents: &mut dyn Read) -> Result<([u8; 32], u64)> {
    let mut hasher = <Hasher as KeyInit>::new_from_slice(key)
        .map_err(|_| Error::invalid("The backup key is the wrong size."))?;
    let mut buffer = vec![0u8; 64 * 1024];
    let mut size = 0u64;
    loop {
        let read = contents.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        Mac::update(&mut hasher, &buffer[..read]);
        size += read as u64;
    }
    Ok((hasher.finalize().into_bytes().into(), size))
}

/// Where contents called `name` are kept, in a library's backup folder.
pub fn path(name: &str) -> String {
    format!("data/{}/{name}", &name[..2.min(name.len())])
}

fn label(name: &str, index: u64, last: bool) -> String {
    format!("mathom backup data/{name}/{index}/{last}")
}

/// Seals `contents` piece by piece into `out`.
pub fn seal(keys: &Keys, name: &str, contents: &mut dyn Read, out: &mut dyn Write) -> Result<()> {
    let mut piece = vec![0u8; PIECE];
    let mut next = vec![0u8; PIECE];
    let mut filled = read_full(contents, &mut piece)?;
    let mut index = 0u64;
    loop {
        // Reading ahead tells whether this piece is the last.
        let more = if filled == PIECE {
            read_full(contents, &mut next)?
        } else {
            0
        };
        let last = more == 0;
        let sealed = crypto::seal(
            &keys.seal,
            &piece[..filled],
            label(name, index, last).as_bytes(),
        )?;
        out.write_all(&(sealed.len() as u32).to_le_bytes())?;
        out.write_all(&sealed)?;
        if last {
            return Ok(());
        }
        std::mem::swap(&mut piece, &mut next);
        filled = more;
        index += 1;
    }
}

/// Opens what [`seal`] wrote into `out`, and says how many bytes came out.
pub fn open(keys: &Keys, name: &str, sealed: &mut dyn Read, out: &mut dyn Write) -> Result<u64> {
    let broken =
        || Error::invalid("A file in the backup is damaged or was changed, so it can't be opened.");
    let mut index = 0u64;
    let mut written = 0u64;
    let mut buffer = Vec::new();
    loop {
        let mut length = [0u8; 4];
        if read_full(sealed, &mut length)? != 4 {
            return Err(broken());
        }
        let length = u32::from_le_bytes(length) as usize;
        if length > SEALED_MAX {
            return Err(broken());
        }
        buffer.resize(length, 0);
        if read_full(sealed, &mut buffer)? != length {
            return Err(broken());
        }
        // The last piece opens only with "last" in its label, any other only without.
        let (plain, last) =
            match crypto::open(&keys.seal, &buffer, label(name, index, false).as_bytes()) {
                Some(plain) => (plain, false),
                None => (
                    crypto::open(&keys.seal, &buffer, label(name, index, true).as_bytes())
                        .ok_or_else(broken)?,
                    true,
                ),
            };
        out.write_all(&plain)?;
        written += plain.len() as u64;
        if last {
            return Ok(written);
        }
        index += 1;
    }
}

/// Reads until `buffer` is full or the end comes, and says how much it read.
fn read_full(from: &mut dyn Read, buffer: &mut [u8]) -> Result<usize> {
    let mut filled = 0;
    while filled < buffer.len() {
        match from.read(&mut buffer[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e.into()),
        }
    }
    Ok(filled)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys() -> Keys {
        Keys::new(Secret::random().unwrap())
    }

    #[test]
    fn names_contents_by_what_they_are_and_whose_key() {
        let keys = keys();
        let (a, size) = keys.name(&mut b"a photo".as_slice()).unwrap();
        assert_eq!(size, 7);
        assert_eq!(a.len(), 64);
        assert_eq!(keys.name(&mut b"a photo".as_slice()).unwrap().0, a);
        assert_ne!(keys.name(&mut b"a photo!".as_slice()).unwrap().0, a);
        // Another backup's key names the same photo differently.
        assert_ne!(self::keys().name(&mut b"a photo".as_slice()).unwrap().0, a);
        assert_eq!(path(&a), format!("data/{}/{a}", &a[..2]));
    }

    #[test]
    fn seals_and_opens_files_of_any_size() {
        let keys = keys();
        for size in [0, 5, PIECE, PIECE + 1, 2 * PIECE + 7] {
            let contents: Vec<u8> = (0..size).map(|i| (i % 251) as u8).collect();
            let mut sealed = Vec::new();
            seal(&keys, "n", &mut contents.as_slice(), &mut sealed).unwrap();
            let mut back = Vec::new();
            assert_eq!(
                open(&keys, "n", &mut sealed.as_slice(), &mut back).unwrap(),
                size as u64
            );
            assert_eq!(back, contents, "{size} bytes");
        }
    }

    #[test]
    fn refuses_contents_that_were_cut_short_or_moved() {
        let keys = keys();
        let contents = vec![7u8; 2 * PIECE + 10];
        let mut sealed = Vec::new();
        seal(&keys, "n", &mut contents.as_slice(), &mut sealed).unwrap();
        let mut out = Vec::new();
        // Under another name.
        assert!(open(&keys, "m", &mut sealed.as_slice(), &mut out).is_err());
        // Without its last piece: the second piece isn't marked last.
        let cut = 2 * (4 + SEALED_MAX);
        assert!(open(&keys, "n", &mut &sealed[..cut], &mut Vec::new()).is_err());
        // With a flipped bit.
        let mut flipped = sealed.clone();
        flipped[100] ^= 1;
        assert!(open(&keys, "n", &mut flipped.as_slice(), &mut Vec::new()).is_err());
    }

    #[test]
    fn hex_round_trips() {
        assert_eq!(hex(&[0, 15, 255]), "000fff");
        assert_eq!(unhex("000fff").unwrap(), vec![0, 15, 255]);
        assert!(unhex("0f0").is_none());
        assert!(unhex("zz").is_none());
    }
}
