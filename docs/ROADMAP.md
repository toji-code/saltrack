# SalTrack — Delivery Roadmap (`ROADMAP.md`)

All platforms share **one React + TypeScript + Vite codebase** with strict adapter isolation (`StorageAdapter`, `KeyManagerAdapter`, `OAuthAdapter`, `BackupAdapter`).

---

## Phase 1 — Windows Desktop MVP (Primary First Build Target)

**Artifact:** `.exe` / `.msi` (offline-first, Tauri v2)

### Milestones
1. **Repository & Spec Lock** *(Complete)* — Hardened specification (`SCOPE.md`), architecture, logical schema, security policy, and GitHub templates.
2. **Project Scaffold & Adapter Foundations**
   - Initialize Vite + React + TypeScript + Tailwind CSS + Zustand + TanStack Query + Zod.
   - Initialize Tauri v2 Rust shell with SQLite + SQLCipher (AES-256) and OS Keychain / DPAPI wrapping a random DEK.
   - Define `StorageAdapter`, `KeyManagerAdapter`, `OAuthAdapter`, `BackupAdapter`, and `ClockGuard`.
3. **Core Payroll Engine (Pure Integer/BigInt Math)**
   - Implement strict rate hierarchy (`Employee > Role > Global Unit`) and effective dating.
   - Implement deterministic calculation order across all 7 work modes + custom pay cycles.
   - Implement deduction priority order, automatic unrecovered debit rollover, and locked FX snapshots.
4. **Core Features & Hardened Workflows**
   - Onboarding with 5 Industry Templates + 1-Click *"Try with Sample Data"* demo workspace.
   - Employees (soft-archive lifecycle, unique/soft-warn Employee Code/Phone/KYC IDs).
   - Units (per-unit decimal precision), Rate Cards, Daily Work Logging (virtualized grid, `Tab`/`Enter`, `Ctrl+K`).
   - Advances, Loans, Partial Split Payouts (Cash + Bank/UPI + reference ID), zero hard-deletes.
   - Editable Fiscal Years with **Preview Impact & Confirm Diff Dialog**, atomic rollover, Persistent Active FY Banner, and immutable `audit_log`.
   - Performance Points (configurable weights) & Unit Analytics (most produced, highest-earning, fastest/easiest unit).
   - RBAC (`Owner`, `Manager`, `Accountant`, `Supervisor`) & Clock Skew Guard (`>5 min` backward jump warning).
5. **Encryption, Optional App Lock & Backups**
   - Optional App Lock (PIN/Biometric, disabled by default) with mandatory 2-of-3 recovery (TOTP `otpauth`, Gmail verification, hashed security questions) and idle auto-lock (`5m`/`15m`/`30m`/`Never`).
   - Encrypted `.saltrack` export/import with SHA-256 checksum, staging verification, Compare Timestamps & Record Counts Dialog, and rolling `N` (`5–10`) versions.
   - Google OAuth 2.0 loopback (`http://localhost:<port>`) / deep link (`saltrack://`) + Google Drive (`appDataFolder` + optional visible `SalTrack Backups/`).
6. **Exports, Import, Accessibility & Release**
   - Bulk CSV/Excel import with dry-run preview & row-level Zod validation (`papaparse`/`xlsx`).
   - PDF payslips (`jspdf`/`pdfmake`) in **A4**, **A5**, and **80mm Thermal Receipt** formats.
   - URL-encoded `wa.me` WhatsApp templates with customizable placeholders.
   - Light / Dark / High-Contrast themes + i18n string wrapper (English first).
   - Legal disclaimer displayed clearly.
   - Package Windows `.exe` / `.msi` via GitHub Releases + Tauri Updater (document SmartScreen prompt for unsigned early builds).

---

## Phase 2 — Web / PWA on Cloudflare Pages

**Target:** `*.pages.dev` (static hosting, free tier)

- Implement `IndexedDB (Dexie.js)` + `Web Crypto API (AES-GCM)` `StorageAdapter` with parity test suite.
- Implement `Google Identity Services` HTTPS redirect `OAuthAdapter`.
- Add Service Worker / PWA manifest for offline caching and update prompts.
- Configure Cloudflare Pages build path ignores so docs-only commits do not consume free-tier build minutes.
- Complete **Google OAuth public verification checklist** (homepage, privacy policy URL, scope justification video) prior to broad public launch.

---

## Phase 3 — Linux & macOS Desktop Builds

**Artifacts:** `.AppImage` / `.deb` (Linux) & `.dmg` (macOS) via GitHub Actions

- Set up GitHub Actions matrix workflows to compile and attach Linux & macOS bundles to GitHub Releases.
- Verify **Linux Secret Service fallback** (explicit passphrase prompt when keyring is absent—never crash).
- Verify macOS Keychain DEK wrapping and document Gatekeeper prompts for early unsigned builds.

---

## Phase 4 — Mobile Expansion (Android & iOS)

**Artifacts:** `.apk` / `.aab` (Android) & iOS via Tauri v2 Mobile

- Wire Android Keystore / iOS Keychain and biometric App Lock wrappers.
- Optimize mobile touch layouts, quick work-log entry, and share-sheet integration for PDFs and `wa.me` links.
- Deep-link OAuth callback (`saltrack://`) testing across mobile browsers.

---

## V2 — Explicitly Deferred Items (OUT of MVP)

> [!NOTE]
> These items MUST NOT be pulled into MVP PRs or Phase 1–4 scope without an explicit roadmap update.

1. **Supabase Free Tier live multi-user cloud sync** (real-time team collaboration across devices)
2. **Photo proofs attached to work logs**
3. **Rework / scrap / quality-rejection photo & penalty workflows**
4. **Employee Self-Service (ESS) standalone portal**
5. **Statutory tax filing automation (PF / ESI / TDS)**
6. **Regional language translation packs** (English ships first using the i18n wrapper built in MVP)
