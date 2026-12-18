# SalTrack — Complete Hardened Specification (`SCOPE.md`)

> **Document Status:** Canonical MVP Specification (Locked)
> **Parent Brand:** Saltrix
> **Product Name:** SalTrack
> **App Store Title:** SalTrack: Staff & Output Pay
> **Primary Build Target:** Windows Desktop (`.exe` / `.msi`) — Offline-First

---

## Core Product Identity

- **App Name:** SalTrack (Parent Brand: Saltrix)
- **App Store Title:** SalTrack: Staff & Output Pay
- **Category:** B2B SaaS / Workforce Management / Dynamic & Output-Based Payroll
- **Target Audience:** Global SMBs, factories, workshops, construction/contracting teams, agencies, retail, gig operations, and hybrid businesses across all industries.
- **Core Value Proposition:** Unlike rigid payroll apps restricted to monthly fixed salaries or simple clock-in attendance, SalTrack calculates earnings dynamically from actual work accomplished across any timeframe, unit type, currency, or industry workflow—while giving employers full control, editable fiscal years, encrypted local-first storage, and a zero-cost self-sustainable architecture.

---

## 10-Pass Adversarial Hardening Matrix (Edge Cases, Worst-Case Failures & Mandatory Countermeasures)

### Pass 1 — Security, SQLCipher Encryption & Key Management

- **Failure Mode:** `.db` file stolen/copied or opened in DB Browser outside SalTrack; OS Keychain missing on minimal Linux distros; user forgets PIN and permanently loses company payroll.
- **Mandatory Countermeasures:**
  - Use **SQLCipher (AES-256)** on desktop/mobile and **Web Crypto AES-GCM** on web IndexedDB so raw database files are unreadable outside SalTrack.
  - Generate a cryptographically random **Data Encryption Key (DEK)** to encrypt the DB. Wrap/store the DEK using **OS Keychain** (Windows Credential Manager, macOS Keychain, Android Keystore, Linux Secret Service with an explicit fallback prompt for a passphrase when a Linux keyring is absent—never crash).
  - **App Lock is OPTIONAL and disabled by default.** When enabled (PIN/Biometric), it wraps the random DEK rather than destroying recoverability. Turning App Lock ON strictly requires setting up at least **2 of 3 recovery methods**:
    1. Authenticator TOTP (`otpauth`)
    2. Gmail recovery verification
    3. Hashed security questions (`Argon2`/`PBKDF2`)
  - Configurable idle auto-lock timeout (`5m` / `15m` / `30m` / `Never`).

---

### Pass 2 — Backup Corruption, Drive Disconnect & Portability

- **Failure Mode:** User revokes Google Drive access and hidden `appDataFolder` is permanently deleted by Google; interrupted backup upload corrupts the `.saltrack` file; restoring an older backup silently overwrites newer local payroll data.
- **Mandatory Countermeasures:**
  - Every `.saltrack` local export and Google Drive snapshot MUST be **AES-256 encrypted before leaving the device** and include a **SHA-256 integrity checksum + schema version header**.
  - On restore, validate checksum and schema compatibility in a **temporary staging location BEFORE touching the live database**. If invalid, abort cleanly with zero data loss.
  - Offer **both** Google Drive `appDataFolder` (hidden clean sync) **AND** an optional user-visible `SalTrack Backups/` folder plus offline local USB/folder `.saltrack` export so revoking OAuth never destroys the only backup.
  - On restore, **ALWAYS display a Compare Timestamps & Record Counts Dialog** (`Overwrite Local` vs `Cancel` vs `Keep Both as Snapshot`)—never silently overwrite.
  - Keep last `N` rolling backup versions (e.g., `5–10`) before pruning the oldest.

---

### Pass 3 — Editable Fiscal Years (FY) & Forward Rollover Integrity

- **Failure Mode:** Employer edits a past FY entry (e.g., changes a rate or adds an advance in FY 2025-26) and silently breaks opening balances, settled payslips, and reports in FY 2026-27; switching FY accidentally logs today's work into last year.
- **Mandatory Countermeasures:**
  - **No hard lock on past FYs.** Employers have full control to switch between any FY and edit past records.
  - Mandatory **Preview Impact & Confirm Diff Dialog** whenever an edit affects a prior FY or a previously settled pay cycle—explicitly showing `Old Opening Balance -> New Opening Balance` for every impacted employee before committing.
  - Wrap FY recalculation inside an **atomic SQLite transaction** so partial failures roll back completely.
  - Persistent, high-visibility **Active FY Banner** when viewing/editing a non-current FY so users cannot accidentally log today's work into an archived year.
  - Log every past-FY edit in the immutable `audit_log` table (`user`, `timestamp`, `entity`, `field`, `old_value`, `new_value`, `reason`).

---

### Pass 4 — Multi-Currency, Precision & Floating-Point Drift

- **Failure Mode:** JavaScript floating-point math (`0.1 + 0.2 = 0.30000000000000004`) causes 1-paisa/1-cent discrepancies across thousands of piece-rate logs; changing exchange rates retroactively alters already-paid salaries.
- **Mandatory Countermeasures:**
  - **NEVER use raw IEEE-754 floats for money.** Store all monetary amounts as **scaled integer minor units** (or exact fixed-decimal strings parsed via `BigInt`/decimal library) and explicitly separate quantity decimals per unit (e.g., `0` for pieces, `2` for hours, `3` for kg/meters).
  - Configurable rounding rule per company/currency (`0.01`, `0.50`, or nearest `1`).
  - Locale formatting toggle: **Indian (`1,00,000.00`)** vs. **International (`100,000.00`)**, plus date format (`DD/MM/YYYY` vs `MM/DD/YYYY`).
  - **Locked Exchange Rates:** Snapshot the exchange rate on each transaction/pay cycle so historical net pay never shifts when rates fluctuate. Live/editable rates apply only to forward entries and consolidated dashboard previews.

---

### Pass 5 — Work Modes, Rate Precedence & Hybrid Math Determinism

- **Failure Mode:** Ambiguous rate resolution when an employee, role, and unit all have different rates; changing a unit rate retroactively wipes out last month's agreed pay; Hybrid Mode double-counts overtime or bonuses.
- **Mandatory Countermeasures:**
  - Strict, deterministic **Rate Hierarchy:** `Employee-Specific Rate > Role/Department Rate > Global Default Unit Rate`.
  - **Effective Dating:** Every rate change creates a new dated record and applies **forward-only by default**, with an explicit optional checkbox to recalculate unpaid entries in the current open cycle.
  - **Deterministic Hybrid Mode Calculation Order** (across all 7 modes: Unit/Piece-Rate, Task/Milestone, Target/Tiered Bonus, Hourly/Overtime, Attendance/Shift, Fixed Salary, Hybrid):
    1. Fixed Base (pro-rated for mid-cycle joiners/exits)
    2. Attendance / Shift adjustment
    3. Unit / Piece-Rate & Task/Milestone earnings
    4. Overtime (daily or weekly threshold with configurable multipliers e.g., `1.5x`, `2.0x`)
    5. Tiered Target / Quota Bonus
    6. Allowances / Additions
    7. Deductions (in strict priority order)
  - Supports **Custom Pay Cycles** (`Daily`, `Weekly`, `Bi-Weekly`, `Monthly`, `Yearly`, `Custom Date Range / Milestone`) per company, department, or individual employee.

---

### Pass 6 — Advances, Loans, Partial Payouts & Audit Integrity

- **Failure Mode:** Gross pay is less than loan EMI + cash advance; deleting a settled payout breaks the running ledger balance; partial cash + UPI payout cannot be reconciled.
- **Mandatory Countermeasures:**
  - Strict **Deduction Priority Order** when `Gross < Total Deductions`: `Statutory/Fixed Deductions -> Loan EMIs -> Mid-Cycle Advances -> Fines/Adjustments`. Any unrecovered balance automatically rolls forward as an **opening debit** in the next cycle.
  - **Zero Hard-Deletes on Money:** Never hard-delete settled ledger rows or employees with history. Use soft-delete (`is_deleted = 1`) and linked reversal/adjustment entries to keep the audit trail mathematically provable.
  - **Split Payout Support:** Record multiple payment methods per settlement (e.g., partial Cash + partial Bank/UPI + transaction reference ID).
  - **Real-time formula:** `Net Payable = Gross Earnings + Bonuses/Allowances - Advances/Deductions + Opening Balance Rollover`.

---

### Pass 7 — Employee Lifecycle, Analytics & Performance Points Gaming

- **Failure Mode:** Employees game piece-rate "points" by rushing low-value/easy units; deleting a departing employee breaks past payroll reports; duplicate phone/ID records corrupt directory lookups.
- **Mandatory Countermeasures:**
  - Archive/deactivate employees (`status = inactive`) instead of deleting them; hide inactive staff from daily logging while retaining historical ledgers and reports.
  - Unique/soft-warn validation on **Employee Code**, **Phone**, and **KYC IDs**.
  - **Configurable Performance Points Formula** (weighted, never hardcoded) so employers control raise criteria—default template:
    - `40%` Target Hit
    - `30%` Attendance/Consistency
    - `20%` Advance Discipline
    - `10%` Tenure/Role Weight
  - Unit analytics track **most produced unit**, **highest-earning unit**, and **fastest/easiest unit** (volume per shift/hour) so employers spot rate imbalances before they inflate payouts.

---

### Pass 8 — Multi-User Permissions & Offline Clock Skew

- **Failure Mode:** A supervisor accidentally edits company-wide rates or past FYs; offline desktop/phone has a wrong system clock (e.g., date reset to 2019), corrupting FY assignment, audit timestamps, and breaking TOTP 2FA codes.
- **Mandatory Countermeasures:**
  - **Role-Based Access Control (RBAC)** for `Owner`, `Manager`, `Accountant`, `Supervisor` (configurable permissions for: `View Salaries`, `Log Work`, `Edit Rates`, `Give Advances`, `Edit Past FY`, `Export/Backup`, `Manage Users`).
  - **Clock Skew Guard:** Compare `Date.now()` against the latest timestamp stored in `audit_log`/`work_logs`. If the device clock jumps backward beyond a safe threshold (e.g., `>5 minutes`), display a **blocking warning** before saving new ledger entries or validating TOTP codes.

---

### Pass 9 — Cross-Platform, OAuth & Free-Tier Operational Risks

- **Failure Mode:** Google OAuth in "Testing" mode expires refresh tokens after 7 days and caps at 100 test users; desktop Tauri app breaks standard web OAuth redirect; unsigned Windows `.exe` triggers SmartScreen; database schema update wipes user data; Cloudflare Pages hits build limits on doc-only pushes.
- **Mandatory Countermeasures:**
  - **Dual OAuth strategy behind an adapter:** Loopback redirect (`http://localhost:<port>`) / deep link (`saltrack://`) for Tauri desktop/mobile, standard HTTPS redirect for Cloudflare Pages web.
  - Document **Google OAuth public verification checklist** (homepage, privacy policy URL, scope justification video) before broad public release.
  - Versioned, **atomic SQLite migrations** that auto-create a local pre-migration encrypted backup before applying any schema upgrade.
  - **Free-Tier Guardrails:** Zero recurring backend bills for MVP; Cloudflare Pages static hosting (avoid unnecessary builds on docs-only edits); GitHub Releases + Tauri Updater for free auto-updates; clear note on Windows SmartScreen / macOS Gatekeeper unsigned-build prompts during early free distribution.

---

### Pass 10 — UX, Onboarding, Scale & Legal Safety

- **Failure Mode:** Non-technical shop/factory owners abandon setup on blank screens; large CSV imports fail halfway; WhatsApp messages truncate or fail on special characters; slow scrolling with 10,000+ work logs.
- **Mandatory Countermeasures:**
  - Built-in **Industry Templates / Presets** (`Manufacturing/Piece-Rate`, `Construction/Contracting`, `Freelance/Task-Based`, `Retail/Shift-Based`, `Corporate/Salaried`) + **1-Click "Try with Sample Data"** demo workspace.
  - **Bulk CSV/Excel Import** with dry-run preview & row-level **Zod** validation before committing.
  - **Virtualized Tables** + keyboard-first desktop entry (`Tab`/`Enter` grid navigation, `Ctrl+K` global search).
  - Print/PDF payslips in **A4**, **A5/Half-page**, and **80mm Thermal Receipt** formats; URL-encoded `wa.me` templates with customizable placeholders (`{name}`, `{cycle}`, `{gross}`, `{advances}`, `{net_due}`, `{balance}`).
  - Display mode toggle (**Light / Dark / High-Contrast**) and **i18n string wrapper from day one** (English first, regional languages ready).
  - **Clear Legal Disclaimer:** State explicitly that SalTrack is a business recordkeeping/payroll calculation tool, **NOT** certified tax/statutory filing software.

---

## Explicitly Out of Scope for MVP (V2-Deferred)

The following items are intentionally excluded from MVP and tracked in [ROADMAP.md](ROADMAP.md):

1. Supabase Free Tier live multi-user cloud sync
2. Photo proofs attached to work logs
3. Rework/scrap/quality-rejection photo & penalty workflows
4. Employee Self-Service (ESS) standalone portal
5. Statutory tax filing automation (PF/ESI/TDS)
