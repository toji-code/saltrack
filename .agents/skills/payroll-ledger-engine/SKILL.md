---
name: payroll-ledger-engine
description: Deterministic SalTrack payroll calculation, rate precedence, 7 work modes, rework netting, FY rollover preview diffs, and zero-float ledger reversal workflows.
---

# Payroll & Ledger Engine Skill

Use this skill when modifying `src/core/money.ts`, `src/core/payrollEngine.ts`, `src/core/fxReport.ts`, `src/core/fyRollover.ts`, `src/views/RatesUnitsView.tsx`, `src/views/WorkLogView.tsx`, `src/views/AdvancesLoansView.tsx`, or `src/views/LedgerPayrollView.tsx`.

## Core Invariants
1. **Exact Integer Math:** Use `bigint` minor units (`deserializeMinor`, `parseDecimalToMinor`, `mulRate(qtyScaled, qtyDecimals, rateMinor)`, `sumMinor`, `formatCurrency`). Zero `parseFloat()`.
2. **Rate Precedence (`resolveEffectiveRate`):**
   - `Employee-Specific` > `Role/Department` > `Global Default Unit`
   - Respect `effective_from` / `effective_to`; rate edits apply forward-only by default.
3. **Deterministic Hybrid Order (all 7 modes):**
   1. Fixed Base (pro-rated for mid-cycle join/exit dates)
   2. Attendance / Shift adjustment
   3. Unit / Piece-Rate & Task/Milestone earnings (only `approval_status === 'approved'`; net out `rejected_qty_scaled` before calling `mulRate`)
   4. Overtime (threshold + multiplier)
   5. Tiered Target / Quota bonus
   6. Allowances / Additions
   7. Deductions in strict priority: `1. Statutory/Fixed -> 2. Loan EMI -> 3. Mid-Cycle Advance -> 4. Fine/Adjustment` (unrecovered balance rolls forward as opening debit).
4. **FY Rollover & Reversals:**
   - Past FYs remain editable; compute `computeFyRolloverPreviewDiff()` and show `FyImpactPreviewModal` before committing.
   - Never hard-delete settled `ledger_entries`; create linked `reversal` entries referencing `reverses_entry_id`.
5. **Testing:** Run `npx vitest run src/core/` after any calculation change.
