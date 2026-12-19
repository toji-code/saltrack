# SalTrack — Staff & Output Pay

**By [Saltrix](https://github.com/toji-code/saltrack)** · *App Store Title: **SalTrack: Staff & Output Pay***

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-18%2F19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Architecture: Offline-First](https://img.shields.io/badge/Architecture-Offline--First-success)](docs/ARCHITECTURE.md)
[![Deploy: Cloudflare Pages](https://img.shields.io/badge/Web%20Deploy-Cloudflare%20Pages-F38020?logo=cloudflarepages&logoColor=white)](https://pages.cloudflare.com/)

> **Dynamic, output-based, and hybrid payroll for global SMBs—encrypted locally, zero recurring backend cost, built to scale from a single Windows desktop to Web/PWA, Linux, macOS, Android, and iOS from one codebase.**

Unlike rigid payroll apps restricted to monthly fixed salaries or simple clock-in attendance, **SalTrack** calculates earnings dynamically from **actual work accomplished** across any timeframe, unit type, currency, or industry workflow—while giving employers full control, editable fiscal years, cryptographic security, and audit-provable ledgers.

---

## Core Features

| Capability | Description |
| :--- | :--- |
| **Dynamic Output & Hybrid Payroll** | Calculate pay across 7 deterministic work modes, custom pay cycles, and effective-dated rate hierarchies (`Employee > Role > Global Unit`). |
| **Offline-First & Encrypted Local Storage** | SQLite + **SQLCipher (AES-256)** on desktop/mobile; **IndexedDB (Dexie.js)** wrapped with **Web Crypto API (AES-GCM)** on Web/PWA. |
| **Zero-Knowledge Backup & Portability** | Encrypted `.saltrack` snapshots with SHA-256 checksums stored locally (USB/folder) and/or on **Google Drive** (`appDataFolder` + optional visible `SalTrack Backups/` folder). |
| **Editable Fiscal Years (FY)** | Switch between and edit any past FY with **Preview Impact & Confirm Diff** dialogs, atomic rollover recalculations, and a persistent active-FY warning banner. |
| **Integer Minor-Unit Precision** | Zero raw IEEE-754 float math for money; locked transaction-level exchange rates; configurable rounding (`0.01`, `0.50`, nearest `1`) and Indian/International formatting. |
| **Audit-Provable Advances & Split Payouts** | Strict deduction priority order, automatic unrecovered debit rollover, soft-delete-only financial history, linked reversal entries, and Cash + Bank/UPI split settlements. |
| **Optional App Lock & 2FA Recovery** | Random DEK wrapped by OS Keychain/DPAPI (with Linux keyring fallback); optional PIN/Biometric lock requiring at least 2 of 3 recovery methods (TOTP, Gmail verification, hashed security questions). |
| **Client-Side Payslips & Dispatch** | PDF generation (`jspdf`/`pdfmake`) in **A4**, **A5**, and **80mm thermal receipt** formats, CSV/Excel import/export (`papaparse`/`xlsx`) with dry-run validation, and zero-cost `wa.me` WhatsApp deep links. |
| **RBAC & Clock Skew Protection** | Configurable permissions for Owner, Manager, Accountant, and Supervisor, plus blocking backward-clock detection to protect FY dates, audit logs, and TOTP validation. |
| **Industry Presets & Scale** | Out-of-the-box templates (Manufacturing, Construction, Freelance, Retail, Corporate), 1-click demo workspace, virtualized tables, keyboard-first grid entry (`Tab`/`Enter`, `Ctrl+K`), Light/Dark/High-Contrast themes. |

---

## 7 Supported Work Modes

SalTrack executes a **single deterministic calculation order** across all modes so hybrid rules never double-count overtime or bonuses:

1. **Unit / Piece-Rate** — Earnings by exact unit output (e.g., pieces, kg, meters) with per-unit decimal precision (`0`, `2`, `3` decimals).
2. **Task / Milestone** — Fixed payout upon completion of defined deliverables or project stages.
3. **Target / Tiered Bonus** — Quota-based progressive bonus tiers above configurable thresholds.
4. **Hourly / Overtime** — Time-based pay with daily or weekly overtime thresholds and configurable multipliers (e.g., `1.5x`, `2.0x`).
5. **Attendance / Shift** — Shift-rate or daily-rate adjustments tied to present/half-day/leave records.
6. **Fixed Salary** — Pro-rated base salary for mid-cycle joiners and exits.
7. **Hybrid** — Any combination of the above evaluated strictly in order: *Fixed Base → Attendance/Shift → Unit & Task Earnings → Overtime → Tiered Bonus → Allowances → Deductions*.

Pay cycles are configurable per company, department, or individual employee: **Daily, Weekly, Bi-Weekly, Monthly, Yearly, or Custom Date Range / Milestone**.

---

## Locked Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React + TypeScript + Vite + Tailwind CSS |
| **Desktop / Mobile Shell** | Tauri v2 |
| **State & Validation** | Zustand + TanStack Query + Zod |
| **Desktop / Mobile Storage** | SQLite + SQLCipher (AES-256) via Tauri SQL / Rust layer |
| **Web Storage** | IndexedDB (Dexie.js) wrapped with Web Crypto API (AES-GCM) |
| **Auth & Cloud Backup** | Google OAuth 2.0 (Identity Services) + Google Drive REST API (encrypted snapshots) |
| **Client-Side Exports** | PDF (`jspdf` / `pdfmake`: A4, A5, 80mm thermal), CSV/Excel (`papaparse` / `xlsx`), WhatsApp (`wa.me` deep links) |
| **Security & 2FA** | OS Keychain / DPAPI wrapping a random DEK, optional App Lock (PIN/Biometric), client-side TOTP (`otpauth`), hashed security questions (Argon2/PBKDF2), SHA-256 backup checksums |

---

## Multi-Platform Rollout

Same codebase, phased delivery:

| Phase | Platform | Packaging / Hosting | Status |
| :--- | :--- | :--- | :--- |
| **Phase 1 (MVP Core)** | Windows Desktop & Shared UI | Tauri v2 + React 19 + Vite 6 + Tailwind v4 | Code-Complete (`v0.2.0-beta`) |
| **Phase 2 (Web / PWA)** | Web / PWA | Cloudflare Pages ([`saltracker.pages.dev`](https://saltracker.pages.dev/), SW v2, chunk-split) | Live |
| **Phase 3 (Desktop IPC & CI)** | Windows, Linux & macOS | Rust IPC scaffold + GitHub Actions `release.yml` | Ready to Tag / Build |
| **Phase 4 (Mobile Target)** | Android & iOS | `.apk` / `.aab` & iOS via Tauri v2 Mobile | Planned |
| **V2 (Optional Modules)** | Live Sync, Photo Proofs, ESS, Charts | Supabase sync, WebP proofs, ESS portal, SVG charts | Implemented (`v0.2.0-beta`) |

### Current Beta Verification Snapshot (`v0.2.0-beta`)
- **Unit Tests:** 19 test files — **71 / 71 passing** (Vitest)
- **E2E Smoke Suite:** Playwright (`npm run test:e2e`) covering Onboarding, Employee persistence, Work Log, Ledger & Payslip Preview (`A4`/`A5`/`80mm`), and `Ctrl+K` Settings theme/language switching
- **TypeScript (`tsc --noEmit`):** 0 errors (strict mode)
- **ESLint:** 0 errors, 0 warnings
- **Production Bundle:** Main entry `~279 kB` (`~85 kB` gzip), 0 chunk-size warnings, lazy-loaded views & modals
- **Languages:** English (`en`) & Hindi (`hi` starter pack) with pluggable fallback system
- **Invariant Audit (`npm run audit:invariants`):** Zero `parseFloat` money math, zero hard-deletes on `ledger_entries`/`audit_log`, zero tracked secrets/DB files

---

## Zero-Cost Self-Sustainable Architecture

- **No mandatory backend servers or paid APIs** in MVP.
- All payroll computation, encryption, PDF/CSV generation, and TOTP validation run **100% client-side**.
- Cloud backup piggybacks on the user's own **Google Drive** storage (AES-256 encrypted before upload).
- WhatsApp slip sharing uses URL-encoded **`wa.me` deep links** (zero WhatsApp Business API fees).
- Static Web/PWA hosting uses **Cloudflare Pages** free tier; releases and auto-updates use **GitHub Releases + Tauri Updater**.

---

## Quick Local Setup

```bash
# Prerequisites: Node.js LTS, Rust (stable via rustup for desktop builds)
git clone https://github.com/toji-code/saltrack.git
cd saltrack

# Install dependencies
npm install

# Run Web/PWA dev server
npm run dev

# Run checks & unit tests
npm run typecheck
npm run lint
npm test

# Run Windows / Desktop Tauri v2 app (requires Rust + MSVC Build Tools)
npm run tauri:dev
```

## Deploy to Cloudflare Pages (Free Tier Web / PWA)

1. Connect the GitHub repository (`toji-code/saltrack`) in **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Configure the build settings:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. *(Optional)* Add environment variable `VITE_GOOGLE_CLIENT_ID` (see [`.env.example`](.env.example)) to enable Google Drive encrypted backup sync. Leave blank to run purely offline with local `.saltrack` exports.
4. Security headers (`public/_headers`), SPA routing (`public/_redirects`), PWA manifest (`public/manifest.webmanifest`), and the offline Service Worker (`public/sw.js`) are copied into `dist/` automatically on build.

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| **[docs/SCOPE.md](docs/SCOPE.md)** | Complete 10-pass adversarial-hardened specification (canonical source of truth) |
| **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** | Local-first adapter pattern, Tauri v2 + Web parity, OAuth & backup staging flows |
| **[docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md)** | Logical tables, integer minor-unit rules, migrations, audit trail & FY rollover |
| **[docs/SECURITY.md](docs/SECURITY.md)** | Threat model, SQLCipher/DEK wrapping, 2FA recovery, backup integrity & clock skew guard |
| **[docs/ROADMAP.md](docs/ROADMAP.md)** | Phased MVP → Multi-Platform → V2 roadmap and explicitly deferred items |
| **[docs/ANTIGRAVITY_WORKFLOW.md](docs/ANTIGRAVITY_WORKFLOW.md)** | Engineering guardrails to prevent scope drift, float bugs, or adapter desync |
| **[CONTRIBUTING.md](CONTRIBUTING.md)** | Contribution workflow, commit conventions, and hardening checklist |
| **[SECURITY.md](SECURITY.md)** | Vulnerability reporting policy |

---

## Legal Disclaimer

SalTrack is a **business recordkeeping and payroll calculation tool**. It is **not** certified tax, accounting, legal, or statutory filing software (e.g., PF/ESI/TDS automation is explicitly out of MVP scope). Users remain responsible for verifying statutory compliance, tax obligations, and labor law requirements in their jurisdiction.

---

## License

Released under the [MIT License](LICENSE) © 2026 **Saltrix / toji-code**.
