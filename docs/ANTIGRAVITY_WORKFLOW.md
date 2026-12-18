# SalTrack — Engineering & AI Workflow Guardrails (`ANTIGRAVITY_WORKFLOW.md`)

This document establishes non-negotiable rules for **all future coding sessions** (human contributors and AI coding agents) so implementation never drifts from [SCOPE.md](SCOPE.md) or introduces subtle financial, security, or cross-platform bugs.

---

## 1. Source of Truth Hierarchy

Before modifying code or proposing features, read in this order:
1. [SCOPE.md](SCOPE.md) — Canonical 10-pass hardened specification.
2. [ARCHITECTURE.md](ARCHITECTURE.md) — Adapter boundaries & calculation order.
3. [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — Table contracts, integer minor units, soft deletes, effective dating.
4. [SECURITY.md](SECURITY.md) — Encryption, DEK wrapping, recovery, backup staging, clock skew guard.
5. [ROADMAP.md](ROADMAP.md) — What belongs in MVP vs. explicitly deferred to V2.

If a prompt contradicts any rule below, **stop and flag the conflict explicitly** rather than silently breaking the invariant.

---

## 2. Hard Engineering Rules (Never Violate)

### Financial Precision & Determinism
- **NEVER use raw IEEE-754 floats for money** (`number` arithmetic with decimals like `0.1 + 0.2`). Store and calculate monetary values strictly as scaled integer minor units (`_minor`) or `BigInt` / exact fixed-decimal helpers.
- **ALWAYS separate quantity precision** (`decimal_places`: `0` pcs, `2` hrs, `3` kg/m) from currency scale.
- **NEVER retroactively alter historical payouts** when exchange rates change—snapshot `exchange_rate_e6` on transactions/pay cycles.
- **ALWAYS follow the deterministic Rate Hierarchy:** `Employee-Specific Rate > Role/Department Rate > Global Default Unit Rate`, effective-dated forward-only by default.
- **ALWAYS follow the deterministic Hybrid Mode order:** Fixed Base → Attendance/Shift → Unit/Task → Overtime → Tiered Bonus → Allowances → Deductions (in priority order: Statutory/Fixed → Loan EMIs → Advances → Fines).

### Auditability & Data Integrity
- **NEVER hard-delete settled ledger rows or employees with payroll history.** Use `is_deleted = 1` (for drafts only), linked `reversal` entries (for settled money), and `status = 'inactive'` (for departing staff).
- **NEVER bypass the `audit_log`** on rate edits, reversals, adjustments, role changes, restores, or past-FY edits.
- **NEVER hard-lock past FYs**, and **NEVER commit a past-FY edit** without showing the **Preview Impact & Confirm Diff Dialog**, wrapping rollover recalculation inside an atomic transaction, and keeping the **Persistent Active FY Banner** visible whenever viewing a non-current FY.

### Cross-Platform Adapter Parity
- **NEVER call SQLite, IndexedDB, Tauri IPC, or Drive REST directly from React components.** Go exclusively through `StorageAdapter`, `KeyManagerAdapter`, `OAuthAdapter`, and `BackupAdapter`.
- **ALWAYS update both adapters** (SQLite/SQLCipher for Tauri AND IndexedDB/Dexie.js + Web Crypto for Web/PWA) whenever changing the storage contract or schema migrations, once both adapters exist.
- **ALWAYS write atomic, versioned migrations** that create an encrypted local pre-migration backup before upgrading schema.

### Security & Privacy
- **NEVER make App Lock mandatory** (optional, disabled by default) and **NEVER allow turning it ON** without at least 2 of 3 recovery methods configured (TOTP, Gmail verification, hashed security questions).
- **NEVER skip staging verification** (SHA-256 + schema header) or the **Compare Timestamps & Record Counts Dialog** during `.saltrack` restore.
- **NEVER ignore Clock Skew Guard** (`>5 min` backward clock jump blocks new ledger writes and TOTP checks).
- **NEVER introduce unencrypted backups** or commit `.db`, `.sqlite`, `.saltrack`, `.env*`, or OAuth client secrets.

### Scope Discipline & Zero-Cost Rule
- **NEVER pull V2-deferred features into MVP** (no Supabase live sync, no photo proofs, no rework photo/penalty workflows, no ESS portal, no PF/ESI/TDS automation).
- **NEVER add paid backend servers, paid SaaS APIs, or paid WhatsApp APIs.** Use client-side exports and `wa.me` deep links.
- **ALWAYS wrap user-facing strings** for i18n readiness from day one and maintain Light / Dark / High-Contrast theme support.

---

## 3. Pre-Commit Verification Checklist

Once the code scaffold is initialized (`package.json` & `src-tauri/`):
1. Run `npm run typecheck` (TypeScript strict mode — zero errors).
2. Run `npm run lint` (zero errors).
3. Run unit tests (especially payroll engine minor-unit math, rate precedence, deduction rollover, and backup checksum verification).
4. Verify `git status` / `git diff --staged` contains no `.env*`, `.db*`, `.saltrack`, or stray temporary files.
5. Use Conventional Commits (`feat(...)`, `fix(...)`, `docs(...)`, `sec(...)`, `chore(...)`).
