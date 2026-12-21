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

## Phase 2 — Web Showcase, Legal & Installer Downloads Portal

**Target:** [https://saltracker.pages.dev/](https://saltracker.pages.dev/) (static hosting, free tier) — **App-First positioning:** primary deliverables are native **Windows, macOS, Linux, Android & iOS** apps via Tauri v2; the website hosts product showcase, `/privacy` & `/terms` pages, installer download links, and an optional local browser preview bench.

- [x] **Phase 2.1 PWA & Cloudflare Pages Config:** `manifest.webmanifest`, minimal offline `sw.js` (production web builds only, skipped on Tauri), `_headers` (security headers + CSP for Google APIs), `_redirects` (SPA routing), `.env.example`, and Cloudflare Pages deploy docs.
- [x] **Phase 2.2 Web Crypto Field Encryption:** `src/security/webFieldCrypto.ts` transparent AES-GCM 256-bit field encryption wrapper wired into `DexieStorageAdapter`.
- [x] **Phase 2.3 Code-Splitting & Bundle Optimization:** Lazy-loaded views/modals, theme-aware `ViewLoadingSkeleton`, Rollup `manualChunks`, and `sw.js` `v2` caching.
- [x] **Phase 2.4 Multi-Currency FX Engine:** `src/core/fxReport.ts` locked `exchange_rate_e6` consolidation, Forward-Only FX table, and Consolidated vs. Native toggles.
- [x] **Phase 2.5 Immutable Audit Log Viewer:** `AuditLogView` with Actor/Entity/Action/Past-FY filters, diff badges, and CSV export.
- [x] **Phase 2.6 Employee Lifecycle Profile Drawer:** `EmployeeProfileDrawer` with 5 tabs, running balance ledger, A4/80mm statement print, and WhatsApp share.
- [x] **Phase 2.7 Factory/Contractor CSV Registers:** Muster Roll (`P`/`½`/`A`/`OT`), Wage Register, and Advance/Loan Outstanding CSV exports with UTF-8 BOM & disclaimer.
- [x] **Phase 2.8 Multi-Language i18n Packs:** Pluggable `en`/`hi` dictionary system with English fallback and `{placeholder}` interpolation.
- [x] Implement `IndexedDB (Dexie.js)` `StorageAdapter` (14 tables + atomic `rw` transactions).
- [x] Implement `Google Identity Services` HTTPS redirect `OAuthAdapter`.
- [ ] Complete **Google OAuth public verification checklist** (homepage, privacy policy URL, scope justification video) prior to broad public launch.

---

## Phase 3 — Desktop Rust IPC, Approval Prep & Cross-Platform Builds

**Artifacts:** `.exe` / `.msi` (Windows), `.AppImage` / `.deb` (Linux) & `.dmg` (macOS) via GitHub Actions

- [x] **Phase 3.1 Rust IPC Scaffold:** `src-tauri/src/keychain.rs` (`KEYRING_UNAVAILABLE` Linux fallback), `src-tauri/src/db.rs` (14-table SQLCipher command scaffold), registered in `lib.rs` and wired into `sqliteAdapter.ts`.
- [x] **Phase 3.2 Optional Work Log Approval & Rework Tracking:** Backward-compatible `approval_status` & `rejected_qty_scaled`, `bigint` netting in `payrollEngine.ts`, and RBAC-guarded Approve/Reject quick actions.
- [x] **Phase 3.3 Alpha Audit & Release Prep:** `CHANGELOG.md`, zero-float / zero-hard-delete / zero-secret grep verification, and synced docs (**15 test files, 57 passing tests**).
- [x] Set up `.github/workflows/release.yml` matrix workflow (`windows-latest`, `ubuntu-22.04`, `macos-latest`) triggered on `workflow_dispatch` or `v*` tags to draft GitHub Releases via `tauri-apps/tauri-action`.
- [ ] Verify native Cargo/SQLCipher compilation locally (after installing Rust + MSVC Build Tools) or via `.github/workflows/release.yml`.
- [ ] Verify **Linux Secret Service fallback** (explicit passphrase prompt when keyring is absent—never crash).
- [ ] Verify macOS Keychain DEK wrapping and document Gatekeeper prompts for early unsigned builds.

---

## Phase 4 — Mobile Expansion (Android & iOS)

**Artifacts:** `.apk` / `.aab` (Android) & iOS via Tauri v2 Mobile

- Wire Android Keystore / iOS Keychain and biometric App Lock wrappers.
- Optimize mobile touch layouts, quick work-log entry, and share-sheet integration for PDFs and `wa.me` links.
- Deep-link OAuth callback (`saltrack://`) testing across mobile browsers.

---

## V2 — Post-MVP Features & Status

> [!NOTE]
> The items below have been built as **optional, backward-compatible V2 modules** in `v0.2.0-beta`, keeping 100% offline-first local storage as the default.

1. [x] **Supabase Free Tier live multi-user cloud sync** (Phase 4.1 — optional, offline-first outbox & conflict resolver)
2. [x] **Photo proofs attached to work logs** (Phase 4.2 — compressed WebP/JPEG, lightbox review, quota monitor)
3. [x] **Rework / scrap / quality-rejection tracking & approval workflow** (Phase 3.2 — `approval_status`, `rejected_qty_scaled`)
4. [x] **Employee Self-Service (ESS) read-only portal & offline HTML statement** (Phase 4.3 — strictly scoped by `employee_id`)
5. [x] **Interactive SVG analytics charts & Custom Report Builder** (Phase 4.4 — zero-dependency, `bigint`-safe geometry)
6. [x] **Playwright E2E smoke suite & invariant audit script** (Phase 4.5 — `npm run test:e2e`, `npm run audit:invariants`)
7. [x] **Hindi (`hi`) starter language pack** (Phase 2.8 — pluggable i18n pack system)
8. [ ] **Statutory tax filing automation (PF / ESI / TDS)** — Out of scope (business recordkeeping tool only).
