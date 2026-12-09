//! Windows Hello: opening the vault with a face, a fingerprint or a PIN.
//!
//! Windows doesn't hand out a stored secret after a Hello check. It signs
//! things with a key that only works after one. So MATHOM has Windows make a
//! Hello key for it, asks it to sign a fixed message, and hashes the
//! signature into the secret that wraps the vault's key. The signature is the
//! same every time (RSA with PKCS#1 v1.5 padding), and only this Windows
//! account on this computer can make it, after passing Hello. KeePassXC opens
//! databases the same way.
//!
//! Other systems have no such key here yet, so they open the vault with the
//! passphrase.

pub use imp::{available, forget, secret};

/// What the UI calls this way of unlocking.
pub const NAME: &str = "windowsHello";

#[cfg(windows)]
mod imp {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;

    use mathom_core::Secret;
    use sha2::{Digest, Sha256};
    use windows::Security::Credentials::{
        KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus,
    };
    use windows::Security::Cryptography::CryptographicBuffer;
    use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow};
    use windows::core::{Array, HSTRING, PCWSTR, w};

    /// The Hello key's name, per Windows account and app.
    const CREDENTIAL: &str = "MATHOM vault";
    /// What's signed. Changing it would lock out every vault set up with it.
    const CHALLENGE: &[u8] = b"MATHOM vault: open with Windows Hello (v1)";

    fn init() {
        // Calls run on worker threads, which need WinRT started. Already
        // started is fine.
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
    }

    pub fn available() -> bool {
        init();
        KeyCredentialManager::IsSupportedAsync()
            .and_then(|op| op.join())
            .unwrap_or(false)
    }

    /// Asks for Windows Hello and returns the secret it unlocks. `create`
    /// makes a new Hello key first, replacing any older one.
    pub fn secret(create: bool) -> Result<Secret, String> {
        init();
        let _front = Foreground::start();
        let name = HSTRING::from(CREDENTIAL);
        let found = if create {
            KeyCredentialManager::RequestCreateAsync(
                &name,
                KeyCredentialCreationOption::ReplaceExisting,
            )
        } else {
            KeyCredentialManager::OpenAsync(&name)
        }
        .and_then(|op| op.join())
        .map_err(failed)?;
        check(found.Status().map_err(failed)?)?;
        let credential = found.Credential().map_err(failed)?;
        let challenge = CryptographicBuffer::CreateFromByteArray(CHALLENGE).map_err(failed)?;
        let signed = credential
            .RequestSignAsync(&challenge)
            .and_then(|op| op.join())
            .map_err(failed)?;
        check(signed.Status().map_err(failed)?)?;
        let buffer = signed.Result().map_err(failed)?;
        let mut signature = Array::<u8>::new();
        CryptographicBuffer::CopyToByteArray(&buffer, &mut signature).map_err(failed)?;
        let digest: [u8; 32] = Sha256::digest(signature.as_slice()).into();
        Ok(Secret::from_bytes(digest))
    }

    /// Removes MATHOM's Hello key.
    pub fn forget() {
        init();
        let _ =
            KeyCredentialManager::DeleteAsync(&HSTRING::from(CREDENTIAL)).and_then(|op| op.join());
    }

    /// What Windows calls it, from `crate::platform`.
    const HELLO: &str = crate::platform::DEVICE_UNLOCK.expect("Windows has a device unlock");

    fn failed(error: windows::core::Error) -> String {
        format!("{HELLO} didn't work: {}", error.message())
    }

    fn check(status: KeyCredentialStatus) -> Result<(), String> {
        Err(match status {
            KeyCredentialStatus::Success => return Ok(()),
            KeyCredentialStatus::UserCanceled => format!("{HELLO} was cancelled."),
            KeyCredentialStatus::UserPrefersPassword => {
                "Open it with your passphrase instead.".to_string()
            }
            KeyCredentialStatus::NotFound => format!(
                "{HELLO} isn't set up for MATHOM any more. Open the vault with your passphrase, then turn it on again in Settings."
            ),
            KeyCredentialStatus::SecurityDeviceLocked => {
                format!("{HELLO} is locked after too many tries. Use your passphrase.")
            }
            _ => format!("{HELLO} didn't work. Use your passphrase."),
        })
    }

    /// Windows opens Hello's dialog behind every other window when a desktop
    /// app asks for it. This finds the dialog and brings it to the front, as
    /// Chromium and KeePassXC do, until it's dropped.
    struct Foreground(Arc<AtomicBool>);

    impl Foreground {
        fn start() -> Self {
            let stop = Arc::new(AtomicBool::new(false));
            let stopped = stop.clone();
            thread::spawn(move || {
                let mut seen = false;
                // Ten seconds to appear, then keep it in front while it's up.
                for _ in 0..100 {
                    if stopped.load(Ordering::Relaxed) {
                        return;
                    }
                    let found =
                        unsafe { FindWindowW(w!("Credential Dialog Xaml Host"), PCWSTR::null()) };
                    if let Ok(dialog) = found
                        && !dialog.is_invalid()
                    {
                        seen = true;
                        unsafe {
                            let _ = SetForegroundWindow(dialog);
                        }
                    }
                    thread::sleep(Duration::from_millis(if seen { 500 } else { 100 }));
                }
            });
            Foreground(stop)
        }
    }

    impl Drop for Foreground {
        fn drop(&mut self) {
            self.0.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use mathom_core::Secret;

    pub fn available() -> bool {
        false
    }

    pub fn secret(_create: bool) -> Result<Secret, String> {
        Err("This computer opens the vault with your passphrase.".into())
    }

    pub fn forget() {}
}
