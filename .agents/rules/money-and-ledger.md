---
trigger: glob
globs: "src/core/**,src/storage/**,src/views/*Ledger*,src/views/*Payroll*,src/views/*Advances*"
---

# Money Math & Ledger Rules

- **Zero raw floats for money:** Use `bigint` minor units (`_minor` strings) and helpers in `src/core/money.ts` (`parseDecimalToMinor`, `mulRate`, `addMinor`, `subMinor`, `sumMinor`, `formatCurrency`, `roundByRule`). Never use `parseFloat()`.
- **Locked FX snapshots:** Always use each transaction's snapshotted `exchange_rate_e6` for historical reporting (`src/core/fxReport.ts`). Forward FX table edits apply only to new entries.
- **Zero hard-deletes:** Never call `.delete()`, `.bulkDelete()`, `.clear()`, or SQL `DELETE FROM` on `ledger_entries` or `audit_log`. Use linked `reversal` entries and `is_deleted = 1` soft deletes.
- **Deterministic payroll order:** Rate precedence is `Employee > Role > Global Default`. Deduction priority is `1. Statutory/Fixed -> 2. Loan EMI -> 3. Mid-Cycle Advance -> 4. Fine/Adjustment`, rolling unrecovered debits forward.
- **Storage adapter parity:** Keep `DexieStorageAdapter` (`src/storage/web/dexieAdapter.ts`) and `TauriSqliteStorageAdapter` (`src/storage/tauri/sqliteAdapter.ts`) aligned with `StorageAdapter` (`src/storage/adapter.ts`).
