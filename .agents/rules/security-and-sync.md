---
trigger: glob
globs: "src/security/**,src/auth/**,src/sync/**,src-tauri/**"
---

# Security, Encryption & Sync Rules

- **Optional App Lock & 2-of-3 Recovery:** Keep App Lock disabled by default. Enabling it requires at least 2 of 3 recovery methods (Authenticator TOTP, Gmail recovery flag, salted PBKDF2 security questions).
- **Backup staging:** Always validate `.saltrack` AES-GCM decryption, SHA-256 checksum, schema version, and Zod schemas inside `stageAndValidateBackup()` before overwriting live storage. Show the timestamp & record-count comparison dialog.
- **Clock Skew Guard:** Compare `Date.now()` against the latest stored timestamp; block new ledger entries and TOTP checks when the clock jumps backward by more than 5 minutes.
- **OAuth & Drive limited-use:** Request only `drive.appdata` and `drive.file` scopes. Auto-load Google Identity Services via `ensureGoogleGsiLoaded()`. Keep `.env.local` gitignored; never commit OAuth secrets or private keys.
- **Tauri Rust IPC:** Keep SQLite/SQLCipher commands (`src-tauri/src/db.rs`) restricted to the 14-table allow-list and handle missing Linux keyrings cleanly via `KEYRING_UNAVAILABLE`.
- **Sync conflicts:** Default money/rate/FY tables (`ledger_entries`, `work_logs`, `rate_cards`, `financial_years`) to `flag_for_review` in `src/sync/conflictResolver.ts` — never silently overwrite concurrent money edits.
