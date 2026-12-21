# Billing Software Parity Audit (`BILLING_PARITY_AUDIT.md`)

**Reference Inspected:** `C:\Users\DEUS\Projects\Project- BILLING SOFTWARE` (read-only analysis — no branding, colors, or proprietary strings copied).
**Target:** SalTrack: Staff & Output Pay (by Saltrix) — Tauri v2 + React + TypeScript + SQLCipher/Dexie.

---

## 1. Navigation & Page Architecture

| Billing Software Pattern (`app/src/`) | SalTrack Equivalent |
| :--- | :--- |
| `AppShell.tsx` + `TopHeader.tsx` + `LeftSidebar.tsx` + `BottomStatusBar.tsx` | 4-zone desktop shell in `src/App.tsx`: minimal dark Top Utility Bar, collapsible Left Sidebar Rail, Sub-Header Action Bar, `data-main-scroll="true"` canvas, thin Bottom Status Bar. |
| `Dashboard` (Sales Analytics) | `DashboardView.tsx` — workforce, output, payroll, advances, attendance & unit analytics; clickable KPIs and summary cards route to matching filtered drilldowns. |
| `Parties` (`features/parties`) | `EmployeesView.tsx` — directory, editable profiles, KYC/bank/contact, live balance, linked Work Done / Payments / Advances / Item usage breakdown. |
| `Items Catalog` (`features/items`) | `RatesUnitsView.tsx` — Pay Basis / Items catalog (`qty * item_price` in `bigint`), optional rate tiers, effective dates, live precedence tester, and per-employee item usage ledger. |
| `Sales / Invoices` (`features/sales`) | `WorkLogView.tsx` — full-window **Add Work Done** multi-item cart, live `bigint` totals, Payment Done / split-settlement option, sortable history, and dedicated **Transaction Detail Page** (reversals & audit trail). |
| `Receipts / Payments` (`features/banking`, vouchers) | `LedgerPayrollView.tsx` — full-window **Add Payment** screen with live interconnected balances (Work Done, Paid, Remaining, Advances/Loans, Net Due), payment history, reversals, A4/A5/80mm payslips. |
| `Credit / Loan Ledger` | `AdvancesLoansView.tsx` — Advances & Loans tracker, priority deduction order (`Statutory -> Loan EMI -> Advance -> Fine`), carry-forward rollover balance, linked reversals. |
| `Attendance & Custom Cycles` | `AttendanceView.tsx` — Full Day (`P`), Half Day (`½`), Quarter Day (`¼`), Hours-Based, Overtime (`OT`), plus custom N-day calculation cycles and Muster Roll CSV export. |
| `Activity Logs` (`features/activity-logs`) | `AuditLogView.tsx` — structured append-only telemetry & forensics ledger (CRUD, reversals, shares, exports, FY edits, navigation, lock/auth events). |
| `Settings` (`features/settings`) | `SettingsView.tsx` — dedicated two-column workspace with its own left sub-menu (`General`, `Companies & Fiscal Years`, `Theme`, `Font & Accessibility`, `Pay Basis & Workflow`, `Users & RBAC`, `Security & App Lock`, `Backup & Sync`, `Audit & Exports`). |

---

## 2. State, Editing & Customization Patterns

- **Zero Native `<select>`:** Use `ModernSelect.tsx` with synchronous `useLayoutEffect` viewport-aware positioning (eliminates `(0,0)` flash), keyboard roving, and Dark/High-Contrast support.
- **Semantic Status Pill:** `StatusBadge.tsx` maps `balance <= 0` (`SETTLED`/`PAID`) → **Emerald** (`₹0.00` is never red), `partial`/`pending` → **Amber**, `unpaid`/`rejected`/`overdue` → **Rose**.
- **Smart Defaults (Zero Fake Entities):** Never hardcode or auto-seed fake `"Cash Sale"` / demo employees. Onboarding creates a **blank company** plus Pay-Basis Items matched to the owner's selected payment basis.
- **Idempotency & Atomic Writes:** Guard Work Done, Payment, and Advance submissions with an in-flight lock + idempotency key and atomic `StorageAdapter.withTransaction()` writes so double-clicks never duplicate ledger rows.
- **Age-Friendly Typography:** Persisted `fontSizeScale`, `fontFamily`, and `fontWeightMode` applied cleanly via CSS variables without breaking `tabular-nums` currency alignment.

---

## 3. User Flow & State Transition Graph

```text
[First Run / Empty DB]
    └─> Onboarding (Company Name + Optional Google Login + Pay Basis Selection)
            └─> Clean Blank Workspace (0 fake employees/transactions; matching Pay-Basis Items seeded)

[Active Workspace]
    ├─> Company / Fiscal Year Switcher -> Scoped Queries + Archived FY Banner + Impact Preview Guard
    ├─> Pay Basis / Items (#/rates) -> Item Price * Qty (exact bigint) + Optional Rate Tiers
    ├─> Work Done (#/work-log) -> Full-Window Multi-Item Cart -> Save (with Payment Done option)
    │       ├─> Updates Employee Live Balance
    │       ├─> Updates Item Usage / "Used By Employees" Ledger
    │       ├─> Updates Payments Screen Net Due
    │       ├─> Updates Dashboard KPIs & Stacked Chart
    │       └─> Appends Audit Log Entry
    │       └─> Row Click -> Transaction Detail Page (Reversal / Print / Share)
    ├─> Payments (#/payroll) -> Full-Window Add Payment -> Live Employee Balance -> Settle / Reversal
    ├─> Advances & Loans (#/advances) -> Issue Advance/Loan -> Priority Deduction / Rollover -> Reversal
    ├─> Attendance (#/attendance) -> Full / Half / Quarter / OT / Hours -> Custom Cycle Length
    └─> Audit Log (#/audit) -> Filter / Search / Export / Inspect Payload Diff
```

---

## 4. History-Aware Scroll Restoration & Gestures

- Unified `routeHistory` / `forwardHistory` stack (`MAX_ROUTE_HISTORY = 50`) in `src/store/useAppStore.ts`.
- Consecutive duplicate guard prevents double entries when re-clicking the active route.
- Non-destructive Home pushes outgoing snapshot onto `routeHistory` so Back returns cleanly.
- Inline editors/drawers register a `backInterceptor` so Back / `Alt+ArrowLeft` / mouse side button `3` / edge-drag closes the editor first.
- Primary `<main>` container carries `data-main-scroll="true"`; inner scrollable panels carry `data-scroll-key`. Double-`rAF` restoration restores exact scroll position after async tables settle.
- `NavigationGestureIndicator.tsx` mutates DOM directly inside `requestAnimationFrame` with zero React re-renders per drag frame, boundary suppression, `p >= 1.0` arm / `p < 0.88` disarm, and `380ms` cooldown.
