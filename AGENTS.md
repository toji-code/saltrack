# SalTrack (by Saltrix) — Always-On Agent Rules

This file defines non-negotiable engineering invariants for **SalTrack: Staff & Output Pay**. Before making architectural changes, consult `docs/SCOPE.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/SECURITY.md`, and `docs/ANTIGRAVITY_WORKFLOW.md`.

## 1. Financial Precision (Zero Floats)
- **NEVER** use raw IEEE-754 floats or `parseFloat()` for money, rates, or totals.
- **ALWAYS** store and compute monetary amounts strictly as `bigint` minor units (`_minor` strings) via `src/core/money.ts`.
- Keep unit quantity precision (`decimal_places`: `0` pcs, `2` hrs, `3` kg/m) separate from currency minor scale.
- Snapshot `exchange_rate_e6` on transactions so historical payouts never shift when forward FX rates change.
- For SVG/CSS chart geometry only, use `ratioPercent()` from `src/components/charts/chartScale.ts`; displayed labels must always come from `formatCurrency()` / `minorToDecimalString()`.

## 2. Auditability & Immutability
- **NEVER** hard-delete `ledger_entries`, `audit_log`, or employees with payroll history.
- Use linked `reversal` entries for money corrections, `is_deleted = 1` for soft deletes, and `status = 'inactive'` for archived employees.
- Never hard-lock past fiscal years (FY). Any past-FY edit must show the **Preview Impact & Confirm Diff** modal and wrap recalculation in an atomic transaction.

## 3. Architecture & Multi-Page Navigation
- Go exclusively through `StorageAdapter` (`src/storage/adapter.ts`) — never call IndexedDB, SQLite, Tauri IPC, or Drive REST directly from React views.
- Keep **every sidebar route mapped 1-to-1** in `ROUTE_VIEW_MAP` (`src/App.tsx`) to its own dedicated view component with `data-testid="page-<route>"`, hash routing (`window.location.hash`), persisted navigation preferences (`src/store/useAppStore.ts`), and RBAC visibility filtering (`src/lib/navigation.ts`, `src/security/rbac.ts`).
- SalTrack is **App-First** (Tauri v2 Windows/macOS/Linux/Android/iOS); `https://saltracker.pages.dev/` serves showcase, `/privacy`, `/terms`, installer downloads, and an optional local preview bench.

## 4. Security & Privacy
- App Lock is **optional and disabled by default**; enabling it strictly requires **2 of 3 recovery methods** (TOTP, Gmail verification, hashed security questions).
- All `.saltrack` backups must be AES-GCM encrypted and staged with SHA-256 + schema/Zod validation before touching live storage.
- Run **Clock Skew Guard** (`>5 min` backward clock jump) before ledger writes or TOTP verification.
- Never commit `.env`, `.env.local`, `.db`, `.sqlite`, `.saltrack`, `.pem`, or `.key` files.

## 5. Required Verification Gate Before Committing
Always run and pass all five checks before committing:
```powershell
npm run audit:invariants
npm run typecheck
npm run lint
npm test
npm run build
```
Use Conventional Commits (`feat(...)`, `fix(...)`, `docs(...)`, `refactor(...)`, `style(...)`, `chore(...)`, `test(...)`).
