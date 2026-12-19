//! OS Keychain / Credential Manager IPC module for SalTrack.
//!
//! Target backends (via `keyring` crate drop-in):
//! - Windows: Windows Credential Manager (DPAPI)
//! - macOS: macOS Keychain
//! - Android: Android Keystore
//! - Linux: Secret Service (libsecret) — when absent on minimal distros, returns
//!   explicit error code `KEYRING_UNAVAILABLE` so the frontend prompts for a
//!   passphrase instead of crashing (docs/SCOPE.md Pass 1 & docs/SECURITY.md §2).

use serde::Serialize;

pub const ERROR_KEYRING_UNAVAILABLE: &str = "KEYRING_UNAVAILABLE";

#[derive(Debug, Clone, Serialize)]
pub struct KeychainError {
    pub code: &'static str,
    pub message: String,
}

impl KeychainError {
    pub fn unavailable(detail: impl Into<String>) -> Self {
        Self {
            code: ERROR_KEYRING_UNAVAILABLE,
            message: detail.into(),
        }
    }
}

/// Retrieves the wrapped Data Encryption Key (DEK) envelope JSON from the OS keyring.
#[tauri::command]
pub fn keychain_get_dek(service: String, account: String) -> Result<Option<String>, KeychainError> {
    if service.trim().is_empty() || account.trim().is_empty() {
        return Err(KeychainError::unavailable(
            "Invalid keychain service or account identifier.",
        ));
    }

    // Drop-in integration point for the `keyring` crate:
    // let entry = keyring::Entry::new(&service, &account).map_err(|e| KeychainError::unavailable(e.to_string()))?;
    // match entry.get_password() { Ok(v) => Ok(Some(v)), Err(keyring::Error::NoEntry) => Ok(None), Err(e) => Err(KeychainError::unavailable(e.to_string())) }
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_none() {
            return Err(KeychainError::unavailable(
                "Linux Secret Service is unavailable (no D-Bus session). Prompt user for a passphrase fallback.",
            ));
        }
    }

    Err(KeychainError::unavailable(
        "OS Keychain crate binding not yet enabled in this scaffold build. Prompt user for passphrase fallback.",
    ))
}

/// Stores the wrapped DEK envelope JSON in the OS keyring.
#[tauri::command]
pub fn keychain_set_dek(
    service: String,
    account: String,
    wrapped_dek_json: String,
) -> Result<(), KeychainError> {
    if service.trim().is_empty() || account.trim().is_empty() || wrapped_dek_json.trim().is_empty()
    {
        return Err(KeychainError::unavailable(
            "Invalid keychain arguments for storing wrapped DEK.",
        ));
    }

    // Drop-in integration point for the `keyring` crate:
    // let entry = keyring::Entry::new(&service, &account).map_err(|e| KeychainError::unavailable(e.to_string()))?;
    // entry.set_password(&wrapped_dek_json).map_err(|e| KeychainError::unavailable(e.to_string()))
    Err(KeychainError::unavailable(
        "OS Keychain crate binding not yet enabled in this scaffold build. Prompt user for passphrase fallback.",
    ))
}

/// Removes the wrapped DEK envelope from the OS keyring.
#[tauri::command]
pub fn keychain_delete_dek(service: String, account: String) -> Result<(), KeychainError> {
    if service.trim().is_empty() || account.trim().is_empty() {
        return Err(KeychainError::unavailable(
            "Invalid keychain service or account identifier.",
        ));
    }

    // Drop-in integration point for the `keyring` crate:
    // let entry = keyring::Entry::new(&service, &account).map_err(|e| KeychainError::unavailable(e.to_string()))?;
    // match entry.delete_credential() { Ok(()) | Err(keyring::Error::NoEntry) => Ok(()), Err(e) => Err(KeychainError::unavailable(e.to_string())) }
    Ok(())
}
