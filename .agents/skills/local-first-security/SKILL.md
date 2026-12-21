---
name: local-first-security
description: SalTrack client-side encryption (AES-GCM/PBKDF2/TOTP), 2-of-3 App Lock recovery, Clock Skew Guard, .saltrack backup staging, and Google OAuth/Drive limited-use boundaries.
---

# Local-First Security Skill

Use this skill when modifying `src/security/*`, `src/auth/*`, `src/sync/*`, `src/components/AppLockOverlay.tsx`, `src/components/ClockSkewModal.tsx`, or backup/restore logic in `src/views/SettingsView.tsx`.

## Core Invariants
1. **DEK Envelope & Optional App Lock:**
   - Random 256-bit AES-GCM Data Encryption Key (DEK) wrapped via PBKDF2 passphrase/PIN (`src/security/crypto.ts`) and/or OS Keychain (`src-tauri/src/keychain.rs`).
   - App Lock is **disabled by default**. Enabling it requires **at least 2 of 3 recovery methods**: Authenticator TOTP (`otpauth`), Gmail recovery flag, and salted PBKDF2 security questions.
2. **IndexedDB Field Encryption:**
   - Keep `src/security/webFieldCrypto.ts` (`enc:v1:<iv>:<ciphertext>`) non-destructive when keys are missing or mismatched — never wipe records silently.
3. **Staged `.saltrack` Backup & Restore:**
   - Encrypt snapshots with AES-GCM and include SHA-256 checksum + schema version header + record counts.
   - Always pass restores through `stageAndValidateBackup()` and show the timestamp & record-count comparison dialog before overwriting live storage.
   - Optionally strip `photo_proof_thumb_data_url` when `includePhotos` is `false` (default `false` > `5 MB`).
4. **Clock Skew Guard:**
   - Run `checkClockSkew(storage)` before ledger writes or TOTP checks; block if device clock jumped backward by `>5 minutes`.
5. **Google OAuth / Drive Limited Use:**
   - Auto-load GSI via `ensureGoogleGsiLoaded()` (`src/auth/oauthAdapter.ts`).
   - Request only `drive.appdata` and `drive.file` scopes. Keep `.env.local` gitignored; never commit client secrets or backup files.
6. **Testing:** Run `npx vitest run src/security/ src/auth/ src/sync/` after security or sync changes.
