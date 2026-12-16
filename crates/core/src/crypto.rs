//! The few cryptographic steps the vault and backups need, kept in one place.
//!
//! - Each has one random 256-bit key. Records, files and copies are sealed
//!   with it using XChaCha20-Poly1305, with a fresh random nonce each time and
//!   what's sealed's own name as associated data, so sealed data can't be
//!   swapped between rows or files.
//! - That key is stored wrapped (sealed the same way) by a key made from each
//!   way of unlocking: Argon2id over what's typed in, or a device secret.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use zeroize::Zeroizing;

use crate::{Error, Result};

pub(crate) const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 24;
const SALT_LEN: usize = 16;

/// A 256-bit key, wiped from memory when it's dropped.
pub struct Secret(Zeroizing<[u8; KEY_LEN]>);

impl Secret {
    pub fn random() -> Result<Self> {
        Ok(Secret(Zeroizing::new(random_bytes()?)))
    }

    pub fn from_bytes(bytes: [u8; KEY_LEN]) -> Self {
        Secret(Zeroizing::new(bytes))
    }

    /// The key's bytes, to keep it somewhere safe like the system's key store.
    pub fn bytes(&self) -> &[u8; KEY_LEN] {
        &self.0
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&(*self.0).into())
    }
}

pub(crate) fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes)
        .map_err(|e| Error::invalid(format!("Couldn't make a random key: {e}")))?;
    Ok(bytes)
}

/// Encrypts `plain`. The result is the nonce followed by the ciphertext.
pub(crate) fn seal(key: &Secret, plain: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    let nonce: [u8; NONCE_LEN] = random_bytes()?;
    let sealed = key
        .cipher()
        .encrypt(&nonce.into(), Payload { msg: plain, aad })
        .map_err(|_| Error::invalid("Couldn't encrypt it."))?;
    let mut out = Vec::with_capacity(NONCE_LEN + sealed.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

/// Decrypts what [`seal`] made. `None` when the key is wrong or the data was
/// changed.
pub(crate) fn open(key: &Secret, sealed: &[u8], aad: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    if sealed.len() < NONCE_LEN {
        return None;
    }
    let (nonce, body) = sealed.split_at(NONCE_LEN);
    let nonce: [u8; NONCE_LEN] = nonce.try_into().ok()?;
    key.cipher()
        .decrypt(&nonce.into(), Payload { msg: body, aad })
        .ok()
        .map(Zeroizing::new)
}

/// How hard Argon2id works: memory in KiB, passes and lanes. Stored with each
/// slot so the costs can rise later without breaking older vaults.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Cost {
    pub memory: u32,
    pub passes: u32,
    pub lanes: u32,
}

impl Cost {
    /// 64 MiB and three passes: about half a second on a laptop, and
    /// expensive to guess at scale.
    pub const DEFAULT: Cost = Cost {
        memory: 64 * 1024,
        passes: 3,
        lanes: 1,
    };

    pub fn to_text(self) -> String {
        format!(
            "argon2id m={} t={} p={}",
            self.memory, self.passes, self.lanes
        )
    }

    pub fn parse(text: &str) -> Option<Cost> {
        let mut parts = text.split_whitespace();
        if parts.next()? != "argon2id" {
            return None;
        }
        let mut cost = Cost {
            memory: 0,
            passes: 0,
            lanes: 0,
        };
        for part in parts {
            let (name, value) = part.split_once('=')?;
            let value: u32 = value.parse().ok()?;
            match name {
                "m" => cost.memory = value,
                "t" => cost.passes = value,
                "p" => cost.lanes = value,
                _ => return None,
            }
        }
        (cost.memory > 0 && cost.passes > 0 && cost.lanes > 0).then_some(cost)
    }
}

pub(crate) fn new_salt() -> Result<[u8; SALT_LEN]> {
    random_bytes()
}

/// Turns something typed in (or a recovery key's bytes) into a key.
pub(crate) fn derive(input: &[u8], salt: &[u8], cost: Cost) -> Result<Secret> {
    let params = Params::new(cost.memory, cost.passes, cost.lanes, Some(KEY_LEN))
        .map_err(|e| Error::invalid(format!("The key settings are broken: {e}")))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = Zeroizing::new([0u8; KEY_LEN]);
    argon
        .hash_password_into(input, salt, out.as_mut())
        .map_err(|e| Error::invalid(format!("Couldn't make the key: {e}")))?;
    Ok(Secret(out))
}

/// Seals the vault's key with a key made from one way of unlocking.
pub(crate) fn wrap(kek: &Secret, key: &Secret, slot: &str) -> Result<Vec<u8>> {
    wrap_as(kek, key, &format!("mathom vault key/{slot}"))
}

pub(crate) fn unwrap(kek: &Secret, wrapped: &[u8], slot: &str) -> Option<Secret> {
    unwrap_as(kek, wrapped, &format!("mathom vault key/{slot}"))
}

/// Seals a key with another, under a label that says what it's for, so a
/// key wrapped for one purpose can't be passed off as another's.
pub(crate) fn wrap_as(kek: &Secret, key: &Secret, label: &str) -> Result<Vec<u8>> {
    seal(kek, key.0.as_ref(), label.as_bytes())
}

pub(crate) fn unwrap_as(kek: &Secret, wrapped: &[u8], label: &str) -> Option<Secret> {
    let plain = open(kek, wrapped, label.as_bytes())?;
    let bytes: [u8; KEY_LEN] = plain.as_slice().try_into().ok()?;
    Some(Secret::from_bytes(bytes))
}

/// Recovery keys: 160 random bits written as 32 characters of Crockford's
/// base32 in groups of four, like `7KQ2-M9XA-…`. No vowels that spell words,
/// and the letters people mix up (O and 0, I, L and 1) read the same.
pub(crate) mod recovery {
    use super::*;

    const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    pub const BYTES: usize = 20;

    pub fn generate() -> Result<Zeroizing<[u8; BYTES]>> {
        Ok(Zeroizing::new(random_bytes()?))
    }

    pub fn format(bytes: &[u8; BYTES]) -> String {
        let mut chars = String::with_capacity(40);
        let mut count = 0;
        let mut buffer: u64 = 0;
        let mut bits = 0;
        for &byte in bytes {
            buffer = (buffer << 8) | u64::from(byte);
            bits += 8;
            while bits >= 5 {
                bits -= 5;
                let index = ((buffer >> bits) & 31) as usize;
                if count > 0 && count % 4 == 0 {
                    chars.push('-');
                }
                chars.push(ALPHABET[index] as char);
                count += 1;
            }
        }
        chars
    }

    /// Reads a recovery key however it was typed: any case, with or without
    /// dashes and spaces.
    pub fn parse(text: &str) -> Option<Zeroizing<[u8; BYTES]>> {
        let mut out = Zeroizing::new([0u8; BYTES]);
        let mut buffer: u64 = 0;
        let mut bits = 0;
        let mut written = 0;
        for c in text.chars() {
            if c == '-' || c.is_whitespace() {
                continue;
            }
            let c = match c.to_ascii_uppercase() {
                'O' => '0',
                'I' | 'L' => '1',
                c => c,
            };
            let value = ALPHABET.iter().position(|&a| a as char == c)? as u64;
            buffer = (buffer << 5) | value;
            bits += 5;
            if bits >= 8 {
                bits -= 8;
                if written == BYTES {
                    return None;
                }
                out[written] = (buffer >> bits) as u8;
                written += 1;
            }
        }
        (written == BYTES && bits == 0).then_some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seals_and_opens() {
        let key = Secret::random().unwrap();
        let sealed = seal(&key, b"passports", b"item-1").unwrap();
        assert!(!sealed.windows(9).any(|w| w == b"passports"));
        assert_eq!(
            open(&key, &sealed, b"item-1").unwrap().as_slice(),
            b"passports"
        );
        // Another row's id, another key or a flipped bit: nothing comes out.
        assert!(open(&key, &sealed, b"item-2").is_none());
        assert!(open(&Secret::random().unwrap(), &sealed, b"item-1").is_none());
        let mut broken = sealed.clone();
        *broken.last_mut().unwrap() ^= 1;
        assert!(open(&key, &broken, b"item-1").is_none());
    }

    #[test]
    fn wraps_the_key_per_slot() {
        let cheap = Cost {
            memory: 64,
            passes: 1,
            lanes: 1,
        };
        let key = Secret::random().unwrap();
        let salt = new_salt().unwrap();
        let kek = derive(b"correct horse", &salt, cheap).unwrap();
        let wrapped = wrap(&kek, &key, "passphrase").unwrap();
        let back = unwrap(&kek, &wrapped, "passphrase").unwrap();
        assert_eq!(*back.0, *key.0);
        assert!(unwrap(&kek, &wrapped, "recovery").is_none());
        let wrong = derive(b"correct horsf", &salt, cheap).unwrap();
        assert!(unwrap(&wrong, &wrapped, "passphrase").is_none());
    }

    #[test]
    fn reads_costs_back() {
        let text = Cost::DEFAULT.to_text();
        assert_eq!(text, "argon2id m=65536 t=3 p=1");
        assert_eq!(Cost::parse(&text), Some(Cost::DEFAULT));
        assert_eq!(Cost::parse("scrypt n=1"), None);
        assert_eq!(Cost::parse("argon2id m=0 t=3 p=1"), None);
    }

    #[test]
    fn recovery_keys_round_trip_however_typed() {
        let bytes = recovery::generate().unwrap();
        let text = recovery::format(&bytes);
        assert_eq!(text.len(), 39);
        assert_eq!(text.split('-').count(), 8);
        assert!(text.split('-').all(|group| group.len() == 4));
        assert_eq!(*recovery::parse(&text).unwrap(), *bytes);
        let sloppy = text
            .to_lowercase()
            .replace('-', " ")
            .replace('0', "o")
            .replace('1', "l");
        assert_eq!(*recovery::parse(&sloppy).unwrap(), *bytes);
        assert!(recovery::parse(&text[..text.len() - 1]).is_none());
        assert!(recovery::parse(&format!("{text}A")).is_none());
        assert!(recovery::parse("UUUU").is_none());
    }
}
