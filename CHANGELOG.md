# Changelog

All notable changes to **SalTrack: Staff & Output Pay** (by **Saltrix**) are documented in this file.

## [0.2.0-beta] — 2026-12-19

### Phase 4.1 — Optional Supabase Live Multi-User Sync & Conflict Resolution (`6976a4a`)
- Added `src/sync/supabaseClient.ts` (`isSupabaseConfigured()`, graceful offline-only fallback), `docs/supabase_schema.sql` (14-table mirror with RLS policy templates), `src/sync/syncEngine.ts` (offline `sync_outbox` queue, batched delta push/pull, exponential backoff), and `src/sync/conflictResolver.ts` (`last_write_wins` for metadata, mandatory `flag_for_review` for money/rate/FY tables).
- Added `src/components/SyncStatusBar.tsx` and Conflict Review Modal wired into `App.tsx`, `useAppStore.ts`, and `SettingsView.tsx`.

### Phase 4.2 — Compressed WebP Photo Proofs & Storage Quota Guard (`a239bea`)
- Added pure Canvas API `src/utils/imageCompressor.ts` (`800px` max edge, WebP quality `0.72` with JPEG fallback, `150 KB` cap, EXIF stripped via canvas redraw, SHA-256 hash).
- Extended `WorkLog` / `workLogSchema` with optional backward-compatible photo proof fields, added `includePhotos` toggle in `backup.ts` & `SettingsView.tsx` (auto-defaults `false` > `5 MB`), **Attach Photo Proof** + **Lightbox Modal** with Approve/Reject actions in `WorkLogView.tsx`, and `navigator.storage.estimate()` quota monitor in `SettingsView.tsx`.

### Phase 4.3 — Employee Self-Service (ESS) Read-Only Portal & Offline Statement (`ff64d1b`)
- Added mobile-first, high-contrast `src/views/EmployeePortalView.tsx` strictly scoped to a single `employee_id` (zero company totals or other employees' salaries).
- Expanded `src/security/rbac.ts` with read-only `Employee` role preset (`canViewOwnRecords`, `canViewEmployeeRecord`, `isEmployeeSelfServiceRole`).
- Added `buildEmployeeStatementHtml()` in `src/utils/export.ts` (self-contained offline HTML, zero `<script>` tags, inline Light/Dark CSS, strictly escaped) and **Preview as Employee (ESS)** button in `EmployeeProfileDrawer.tsx`.

### Phase 4.4 — Zero-Dependency SVG Analytics Charts & Custom Report Builder (`2ccd3af`)
- Added `src/components/charts/chartScale.ts` (`bigint`-safe ratio scaling guarding `0`, negatives, `NaN`, and `Infinity`), `PayrollTrendChart.tsx`, `UnitOutputBreakdownChart.tsx`, and `AttendanceMixDonut.tsx` integrated into `DashboardView.tsx`.
- Added lazy-loaded `src/components/ReportBuilderModal.tsx` with data-source/date/role/status filters, column toggles, live 20-row preview, **Export CSV**, and **Print Report (A4 Landscape)**.

### Phase 4.5 — Playwright E2E Smoke Suite, Invariant Audit & v0.2.0-beta Prep
- Added `playwright.config.ts` and `e2e/smoke.spec.ts` covering Onboarding, Employee persistence across reload, Work Log, Ledger & Payslip Preview layouts (`A4`/`A5`/`80mm`), and `Ctrl+K` Settings theme/language switching against `npm run preview`.
- Added `scripts/check-invariants.mjs` (`npm run audit:invariants`) checking zero `parseFloat`, zero hard-deletes on `ledger_entries`/`audit_log`, and zero tracked secrets/DB files.
- Wired `audit:invariants`, `typecheck`, `lint`, `test`, and `build` into `.github/workflows/ci-checks.yml` (preserving `paths-ignore` for docs-only commits).

## [0.1.0-alpha] — 2026-12-19

### Phase 0 — Specification & Repository Setup (`ecc3ef1`)
- Hardened 10-pass adversarial specification (`docs/SCOPE.md`), architecture (`docs/ARCHITECTURE.md`), 14-table logical schema (`docs/DATABASE_SCHEMA.md`), threat model (`docs/SECURITY.md`), delivery roadmap (`docs/ROADMAP.md`), and engineering guardrails (`docs/ANTIGRAVITY_WORKFLOW.md`).
- MIT License (`Saltrix / toji-code`), root `SECURITY.md`, `CONTRIBUTING.md`, issue/PR templates, `.gitignore`, and placeholder CI workflow.

### Phase 1.1 — App Scaffold, Money Math & Storage Adapter (`82610d2`)
- Initialized React 19 + TypeScript (strict) + Vite 6 + Tailwind CSS v4 + Zustand + TanStack Query + Zod + Dexie + Tauri v2 skeleton (`src-tauri/`).
- Exact zero-float `bigint` minor-unit math utilities (`src/core/money.ts`) with Indian (`1,00,000.00`) and International (`100,000.00`) locale formatting, `DD/MM/YYYY` / `MM/DD/YYYY` date formatting, rounding rules (`0.01`, `0.50`, `1`), and locked FX conversion.
- Canonical 14-table TypeScript types & Zod schemas (`src/core/types.ts`, `src/core/schemas.ts`) and unified `StorageAdapter` (`DexieStorageAdapter` + `TauriSqliteStorageAdapter`).

### Phase 1.2 — Security Envelope, Encrypted Backup & Payroll Engine (`c7e6a38`)
- Web Crypto `AES-GCM` 256-bit envelope, random DEK generation, PBKDF2 wrapping, SHA-256 checksums, salted PBKDF2 security questions, RFC 6238 TOTP (`otpauth`), and mandatory 2-of-3 recovery rule (`src/security/crypto.ts`).
- Encrypted `.saltrack` backup export & staged restore validation (`src/security/backup.ts`) with SHA-256, schema version, and full Zod row verification before touching live data.
- Clock Skew Guard (`src/security/clockSkew.ts`) detecting backward system clock jumps >5 minutes.
- Deterministic rate hierarchy (`Employee > Role > Global`), all 7 work modes + Hybrid order, deduction priority rollover (`src/core/payrollEngine.ts`), FY rollover preview diff engine (`src/core/fyRollover.ts`), and 5 industry presets + sample workspace seeder (`src/core/templates.ts`).

### Phase 1.3 — Full Interactive UI Views (`ebb926a`)
- Implemented `DashboardView`, `EmployeesView` (directory + units/rate cards), `WorkLogView` (single + bulk team grid), `LedgerPayrollView` (advances, split payouts, linked reversals, wage CSV), and `SettingsView`.
- Added `OnboardingView`, `ClockSkewModal`, `FyImpactPreviewModal`, `GlobalSearchModal` (`Ctrl+K`), Light/Dark/High-Contrast themes, and persistent archived-FY warning banner.

### Phase 1.4 — Google OAuth/Drive Encrypted Backup, CSV Import & RBAC (`eefda48`)
- Dual Google OAuth 2.0 adapter (`src/auth/oauthAdapter.ts`: GIS Web + Tauri loopback stub) and Google Drive REST v3 encrypted backup service (`src/security/driveSync.ts`: `appDataFolder` + `SalTrack Backups/`, rolling retention, staged restore).
- RFC-4180 CSV dry-run importer with row-level Zod validation and atomic transactions (`src/utils/csvImport.ts`, `src/components/CsvImportModal.tsx`).
- Local multi-user 4-role RBAC permission matrix (`src/security/rbac.ts`: Owner, Manager, Accountant, Supervisor) wired across UI controls.

### Phase 1.5 — App Lock Overlay, Print Preview & Performance Polish (`27b8f9c`)
- Live `AppLockOverlay` with PIN unlock, 2-of-3 recovery reset flow, manual **Lock Now**, and `useIdleLock` (`5m`/`15m`/`30m`/`Never`).
- Live `PayslipPreviewModal` supporting **A4**, **A5**, and **80mm Thermal Receipt** layouts + customizable `wa.me` WhatsApp preview.
- Client-side `TablePagination` (`100` rows/page) for large work-log and ledger tables, `Escape` modal dismissal, and `PrivacyPolicyModal` for Google OAuth verification readiness.

### Phase 2.1 — Cloudflare Pages PWA & Cross-Platform Release Workflow (`7b29176`)
- Added `public/manifest.webmanifest`, `public/icon.svg`, `public/sw.js` (production web builds only, skipped on Tauri), `public/_headers`, `public/_redirects`, and `.env.example`.
- Added `.github/workflows/release.yml` matrix build (`windows-latest`, `ubuntu-22.04`, `macos-latest`) drafting GitHub Releases on `v*` tags or manual dispatch.

### Phase 2.2 — Web Crypto Field Encryption in Dexie Adapter (`bfd589b`)
- Added `src/security/webFieldCrypto.ts` (`enc:v1:<iv>:<ciphertext>`) encrypting sensitive IndexedDB fields while preserving queryable indexes and gracefully handling missing/wrong DEK without wiping records.

### Phase 2.3 — Code-Splitting & Bundle Optimization (`b591809`)
- Lazy-loaded all main views and heavy modals (`CsvImportModal`, `PayslipPreviewModal`, `EmployeeProfileDrawer`, `AuditLogView`) with theme-aware `ViewLoadingSkeleton`.
- Configured Rollup `manualChunks` (`react-vendor`, `dexie`, `zod`, `lucide-react`) cutting main entry from `651.82 kB` to `~272.92 kB` (`83.86 kB` gzip) with zero chunk warnings, and updated `sw.js` (`saltrack-shell-v2`).

### Phase 2.4 — Multi-Currency FX Engine & Consolidated Reporting (`3800525`)
- Added `src/core/fxReport.ts` (`bigint` + locked `exchange_rate_e6` rollups), editable Forward-Only Exchange Rates Table in `SettingsView`, and **Consolidated vs. Native Currency** toggles in `DashboardView` and `LedgerPayrollView`.

### Phase 2.5 — Immutable Audit Log Viewer (`b595b08`)
- Added `AuditLogView` with Actor, Entity Type, Action, Past-FY Only, and date-range filters, `Old → New` diff badges, pagination, CSV export, and `Ctrl+K` integration.

### Phase 2.6 — Employee Lifecycle Profile Drawer (`0be9c26`)
- Added `EmployeeProfileDrawer` (Overview & KYC, Active Rate Card, Work History, Running Balance Ledger, Performance Points Breakdown) with 1-click A4/80mm statement print and WhatsApp share.

### Phase 2.7 — Muster Roll, Wage Register & Advance CSV Exports (`3a7b0c1`)
- Added pure Excel-compatible formatters (`buildMusterRollCsv`, `buildWageRegisterCsv`, `buildAdvanceOutstandingCsv`) with UTF-8 BOM, non-tax-filing disclaimer, and department-filtered **Reports & Exports** card in `LedgerPayrollView`.

### Phase 2.8 — Multi-Language i18n Packs & Hindi Starter (`3955e15`)
- Refactored `src/lib/i18n.ts` into a pluggable pack system (`en`, `hi`) with automatic English fallback and `{placeholder}` interpolation, plus `src/lib/locales/hi.ts` and Language Selector in `SettingsView`.

### Phase 3.1 — Tauri v2 Rust IPC Command Scaffold (`e15c3d8`)
- Added `src-tauri/src/keychain.rs` (`KEYRING_UNAVAILABLE` Linux fallback) and `src-tauri/src/db.rs` (`db_init`, `db_query`, `db_execute`, `db_transaction`, `db_export_snapshot` with 14-table allow-list), registered in `lib.rs` and wired into `sqliteAdapter.ts`.

### Phase 3.2 — Optional Work Log Approval Workflow & Rework Tracking (`2a2b516`)
- Added backward-compatible optional `approval_status` (`pending` / `approved` / `rejected`) and `rejected_qty_scaled` fields on `WorkLog`, pure `bigint` netting in `payrollEngine.ts`, and RBAC-guarded Approve/Reject quick actions in `WorkLogView`.

### Phase 3.3 — Final Alpha Audit & Release Readiness
- Verified zero `parseFloat` calls, zero hard-deletes on `ledger_entries`/`audit_log`, and zero tracked secrets/DB files.
- Synced `CHANGELOG.md`, `docs/ROADMAP.md`, and `README.md` with exact verification metrics (**15 test files, 57 passing tests**, 0 TypeScript errors, 0 ESLint warnings, 0 build chunk warnings).
