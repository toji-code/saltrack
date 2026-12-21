---
name: tauri-desktop-mobile
description: SalTrack Tauri v2 desktop/mobile packaging, Rust IPC commands for SQLCipher and OS keychain, icons, and cross-platform GitHub Actions releases.
---

# Tauri v2 Desktop & Mobile Skill

Use this skill when modifying `src-tauri/**`, `.github/workflows/release.yml`, `src/storage/tauri/sqliteAdapter.ts`, or `src/components/WebShowcaseBanner.tsx`.

## Architecture & Commands
- **Rust Keychain (`src-tauri/src/keychain.rs`):** Wraps OS Credential Manager / Keychain / Secret Service. Must return `KEYRING_UNAVAILABLE` when a minimal Linux distro lacks a keyring so the frontend can prompt for a passphrase cleanly (never panic/crash).
- **Rust DB (`src-tauri/src/db.rs`):** Exposes IPC commands `db_init`, `db_query`, `db_execute`, `db_transaction`, and `db_export_snapshot` enforcing the 14-table allow-list and prepared for SQLCipher AES-256.
- **Tauri Config (`src-tauri/tauri.conf.json`):** Keep `bundle.targets: "all"` so `.github/workflows/release.yml` produces installers for Windows (`.exe`/`.msi`), Linux (`.AppImage`/`.deb`/`.rpm`), and macOS (`.dmg`/`.app`).
- **Icons (`src-tauri/icons/`):** Generated via `npm run tauri icon <path-to-square-png>` and referenced in `bundle.icon`.
- **App-First Web Boundary:** Guard desktop-only vs. web-only behaviors with `isTauriRuntime()`. `WebShowcaseBanner` renders only when `!isTauriRuntime()`.
- **Local vs. CI Builds:** Rust/MSVC is not required on machines that only build the web preview; pushing a `v*` tag triggers `.github/workflows/release.yml` to draft cross-platform GitHub Releases automatically.

## Optional Upstream Tauri v2 Reference Skills
If inspecting or installing upstream Tauri skills manually later:
```powershell
# Optional manual inspection (do not commit unrelated third-party bundles into src/)
git clone https://github.com/full-stack-skills/tauri-skills.git
```
