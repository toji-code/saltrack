# SalTrack — Security Architecture & Threat Model (`SECURITY.md`)

> **Root Policy:** See [../SECURITY.md](../SECURITY.md) for vulnerability reporting procedures.

SalTrack stores sensitive payroll, employee directory, payout, and business performance data locally on user devices and in optional encrypted cloud backups. Security is designed to prevent unauthorized offline access, silent data corruption, permanent lockout, and accidental operator mistakes.

---

## 1. Threat Model & Mitigations

| Threat | Impact | Mitigation |
| :--- | :--- | :--- |
| **Stolen/copied raw `.db` file** (opened in DB Browser or forensic tool) | Full exposure of salaries, staff contacts, and advances | **SQLCipher (AES-256)** on desktop/mobile; **Web Crypto AES-GCM** on Web/PWA IndexedDB. Raw files are unreadable without the random DEK. |
| **Missing OS keyring on minimal Linux distros** | App crash or silent fallback to plaintext key storage | Explicit **passphrase prompt fallback** when Linux Secret Service is unavailable—never crash and never store unencrypted keys. |
| **Forgotten App Lock PIN** | Permanent loss of company payroll data | App Lock is **optional and disabled by default**. It wraps a random DEK rather than deriving the sole DB key from the PIN. Enabling App Lock **requires at least 2 of 3 recovery methods**. |
| **Google Drive OAuth revocation / hidden `appDataFolder` deletion** | Loss of sole backup copy | Support **both** hidden `appDataFolder` AND optional user-visible `SalTrack Backups/` folder, plus offline local USB/folder `.saltrack` exports. |
| **Interrupted or tampered `.saltrack` backup** | Corrupted database on restore | AES-256 encryption + **SHA-256 integrity checksum + schema version header**. Verified in a **temporary staging location** before touching live data. |
| **Accidental downgrade restore overwriting newer payroll** | Silent loss of recent work logs and payouts | Mandatory **Compare Timestamps & Record Counts Dialog** (`Overwrite Local` vs `Cancel` vs `Keep Both as Snapshot`). |
| **Device system clock reset backward (offline PC/phone)** | Corrupted FY dates, audit timestamps, broken TOTP validation | **Clock Skew Guard** compares `Date.now()` against latest stored timestamp in `audit_log`/`work_logs`; blocks writes & TOTP validation with a warning if backward skew exceeds `>5 minutes`. |
| **Unauthorized staff editing rates or past FYs** | Fraudulent payouts or broken historical balances | **RBAC** (`Owner`, `Manager`, `Accountant`, `Supervisor`) with granular permissions and immutable `audit_log` tracking. |
| **Malicious or buggy schema upgrade** | Wiped or half-migrated payroll database | Automatic **pre-migration encrypted local backup** + atomic SQLite/IndexedDB transactions. |
| **Unsecured secrets in source repo** | Leaked OAuth credentials or sample payroll data | Strict `.gitignore` blocking `.env*`, `*.db*`, `*.saltrack`, keystores, and secret JSON files. |

---

## 2. Encryption & Key Management (DEK Envelope Model)

```mermaid
flowchart TD
    DB["SQLite + SQLCipher (AES-256)<br/>or IndexedDB + Web Crypto AES-GCM"]
    DEK["Random Data Encryption Key (DEK)<br/>(256-bit CSPRNG)"]
    OSKey["OS Keychain / DPAPI / Keystore<br/>(Linux: Secret Service or Passphrase Fallback)"]
    AppLock["Optional App Lock (Disabled by Default)<br/>(PIN / Biometric Wrapper)"]
    Recovery["Mandatory Recovery Slots (min 2 of 3)<br/>1. TOTP (otpauth)<br/>2. Gmail Recovery Verification<br/>3. Hashed Security Questions (Argon2 / PBKDF2)"]

    DEK --> DB
    OSKey --> DEK
    AppLock -.wraps when enabled.-> DEK
    Recovery -.recovers DEK wrap.-> DEK
```

### Key Rules

1. **Random DEK Generation:** Created once per workspace using a CSPRNG (OS crypto RNG / `crypto.getRandomValues`).
2. **At-Rest Key Storage:**
   - **Windows:** Windows Credential Manager / DPAPI.
   - **macOS:** macOS Keychain.
   - **Android:** Android Keystore.
   - **Linux:** Secret Service (libsecret); if absent, prompt user explicitly for a passphrase (never crash, never silently write plaintext key to disk).
   - **Web / PWA:** Web Crypto API (`AES-GCM` with `PBKDF2`/`Argon2` wrapped DEK + recovery wrap slots).
3. **Optional App Lock:**
   - Disabled by default for frictionless SMB onboarding.
   - Configurable idle auto-lock timeout: `5m`, `15m`, `30m`, or `Never`.
   - Cannot be switched ON until the owner configures **at least 2 of 3 recovery methods**:
     1. Authenticator TOTP (`otpauth`)
     2. Gmail recovery verification
     3. Hashed security questions (`Argon2` / `PBKDF2` with per-answer salt)
4. **Zero Plaintext Secrets:** Security answers, PINs, and recovery tokens are never stored in plaintext or logged to console/telemetry.

---

## 3. Backup Format & Restore Integrity (`.saltrack`)

Every exported local or Google Drive snapshot follows a strict envelope format:

- **Header (authenticated metadata):**
  - Magic identifier & envelope format version
  - `schema_version` (integer matching DB migrations)
  - `created_at` (UTC ISO-8601)
  - `record_counts` (`employees`, `work_logs`, `ledger_entries`, etc.)
  - `sha256_checksum` (hex digest of the encrypted payload)
  - Encryption metadata (cipher, salt/IV/nonce)
- **Payload:**
  - **AES-256 encrypted** before leaving the device (never uploaded plaintext to Google Drive).
- **Restore Staging Procedure:**
  1. Read `.saltrack` into a temporary staging path / memory buffer.
  2. Validate envelope format, `SHA-256` checksum, and `schema_version` compatibility.
  3. Abort cleanly with zero modifications to the live DB if any check fails.
  4. Display the **Compare Timestamps & Record Counts Dialog** (`Overwrite Local` / `Cancel` / `Keep Both as Snapshot`).
  5. If `Overwrite Local` is chosen, auto-backup the current live DB first, then swap atomically.
- **Rolling Retention:** Maintain the last `N` versions (`5–10`, configurable) before pruning the oldest snapshot.

---

## 4. Clock Skew Guard

Offline devices frequently suffer dead CMOS batteries or manually altered system dates. To protect FY boundaries, audit ordering, and TOTP validation:

- Before writing new `work_logs`, `ledger_entries`, `audit_log` rows, or validating TOTP 2FA codes, compare `Date.now()` against the latest stored timestamp (`MAX(timestamp)` from `audit_log` and `MAX(created_at)` from `work_logs`).
- If `device_time < latest_stored_time - 5 minutes`, show a **blocking warning dialog** instructing the user to verify and correct their device clock before proceeding.

---

## 5. Role-Based Access Control (RBAC)

Default roles: `Owner`, `Manager`, `Accountant`, `Supervisor`.

Granular permissions checked before every sensitive UI action and adapter write:
- `can_view_salaries`
- `can_log_work`
- `can_edit_rates`
- `can_give_advances`
- `can_edit_past_fy`
- `can_export_backup`
- `can_manage_users`

`Owner` is protected (`is_system_role = 1`) so a workspace cannot lock itself out of administrative controls.

---

## 6. OAuth, Distribution & Vulnerability Handling

- **Dual OAuth Adapter:** PKCE loopback (`http://localhost:<port>`) or deep link (`saltrack://`) on Tauri v2 desktop/mobile; HTTPS redirect via Google Identity Services on Cloudflare Pages.
- **Unsigned Early Releases:** Early free desktop builds may trigger Windows SmartScreen or macOS Gatekeeper prompts until code-signing certificates are adopted; always publish checksums alongside GitHub Releases.
- **Reporting Vulnerabilities:** Do not file public GitHub issues for security flaws. Follow [../SECURITY.md](../SECURITY.md).
