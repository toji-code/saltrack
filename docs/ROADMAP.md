# SalTrack — Delivery Roadmap (`ROADMAP.md`)

All platforms share **one React + TypeScript + Vite codebase** with strict adapter isolation (`StorageAdapter`, `KeyManagerAdapter`, `OAuthAdapter`, `BackupAdapter`).

---

## Phase 1 — Windows Desktop MVP (Primary First Build Target)

**Artifact:** `.exe` / `.msi` (offline-first, Tauri v2)

### Milestones
- [x] **1. Repository & Spec Lock** — Hardened specification (`SCOPE.md`), architecture, logical schema, security policy, and GitHub templates.
- [x] **2. Project Scaffold & Adapter Foundations (Phase 1.1)** — Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + Zustand + TanStack Query + Zod + Dexie, Tauri v2 config (`src-tauri/`), exact `bigint` money math (`money.ts` + Vitest), 14-table types & Zod schemas, unified `StorageAdapter` (`DexieStorageAdapter` + `TauriSqliteStorageAdapter`).
- [x] **3. Security Envelope, Backup Staging & Core Payroll Engine (Phase 1.2)** — AES-GCM / PBKDF2 / SHA-256 / TOTP (`otpauth`) envelope (`crypto.ts`), mandatory 2-of-3 recovery rule, `.saltrack` staging backup/restore (`backup.ts`), Clock Skew Guard (`clockSkew.ts`), deterministic rate precedence & all 7 work modes (`payrollEngine.ts`), FY rollover preview diff (`fyRollover.ts`), and 5 industry presets + sample workspace seeder (`templates.ts`).
- [x] **4. Full Interactive UI Views (Phase 1.3)** — Dashboard, Employees & Rates, Daily Work Log (single + bulk grid), Ledger & Payroll (split payouts, reversals, advances/EMIs), Settings, Onboarding, `Ctrl+K` Global Search, Clock Skew & FY Impact Preview modals.
- [x] **5. Google OAuth/Drive Backup, CSV Import & Local RBAC (Phase 1.4)** — Dual OAuth adapter (GIS Web + Tauri loopback stub), Google Drive REST v3 encrypted backup with `appDataFolder` + `SalTrack Backups/` & rolling retention, RFC-4180 CSV dry-run importer with Zod validation, and 4-role RBAC permission matrix.
- [x] **6. App Lock Overlay, Print Preview & Performance Polish (Phase 1.5)** — Idle timeout watcher (`useIdleLock`), live App Lock overlay + 2-of-3 recovery flow, live A4/A5/80mm Payslip Print Preview & WhatsApp template modal, table pagination (`100` rows/page), `Escape` modal dismissal, expanded i18n wrapper, and Privacy Policy & Legal Disclaimer modal.
- [ ] **7. Native Windows SQLCipher & OS Keychain Binding** — Requires Rust/MSVC toolchain on build machine (or GitHub Actions `release.yml` workflow) to compile `.exe` / `.msi` and bind native SQLCipher/DPAPI commands.

---

## Phase 2 — Web / PWA on Cloudflare Pages

**Target:** `*.pages.dev` (static hosting, free tier)

- [x] **Phase 2.1 PWA & Cloudflare Pages Config:** `manifest.webmanifest`, minimal offline `sw.js` (production web builds only, skipped on Tauri), `_headers` (security headers + CSP for Google APIs), `_redirects` (SPA routing), `.env.example`, and Cloudflare Pages deploy docs.
- [x] Implement `IndexedDB (Dexie.js)` `StorageAdapter` (14 tables + atomic `rw` transactions).
- [x] Implement `Google Identity Services` HTTPS redirect `OAuthAdapter`.
- [ ] Add Web Crypto AES-GCM field/payload encryption wrapper inside `DexieStorageAdapter`.
- [ ] Complete **Google OAuth public verification checklist** (homepage, privacy policy URL, scope justification video) prior to broad public launch.

---

## Phase 3 — Linux & macOS Desktop Builds

**Artifacts:** `.AppImage` / `.deb` (Linux) & `.dmg` (macOS) via GitHub Actions

- [x] Set up `.github/workflows/release.yml` matrix workflow (`windows-latest`, `ubuntu-22.04`, `macos-latest`) triggered on `workflow_dispatch` or `v*` tags to draft GitHub Releases via `tauri-apps/tauri-action`.
- [ ] Verify **Linux Secret Service fallback** (explicit passphrase prompt when keyring is absent—never crash).
- [ ] Verify macOS Keychain DEK wrapping and document Gatekeeper prompts for early unsigned builds.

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
