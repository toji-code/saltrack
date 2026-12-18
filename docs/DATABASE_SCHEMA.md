# SalTrack — Logical Database Schema (`DATABASE_SCHEMA.md`)

This document defines the canonical logical data model shared identically across:
- **Desktop / Mobile:** SQLite + SQLCipher (AES-256)
- **Web / PWA:** IndexedDB (Dexie.js) wrapped with Web Crypto API (AES-GCM)

---

## 1. Global Schema Rules & Precision Standards

1. **Monetary Values (Zero Floats):**
   - Every monetary column uses suffix `_minor` and is stored as an **exact scaled integer (`INTEGER` / `BIGINT` in SQLite; serialized decimal-integer string / `BigInt` in JS/TS)**.
   - Example: `$125.50` (scale `2`) is stored as `12550`. `₹1,000.00` (scale `2`) is stored as `100000`.
   - Each company/currency stores `currency_minor_scale` (typically `2`, or `0`/`3` where required) and `rounding_rule` (`0.01`, `0.50`, or `1.00`).
2. **Quantities (Separated from Money):**
   - Work quantities store `quantity_scaled` (`INTEGER`/`BIGINT`) paired with the unit's `decimal_places` (`0` for pieces, `2` for hours, `3` for kg/meters).
3. **Locked Exchange Rates:**
   - Multi-currency transactions store `exchange_rate_e6` (fixed-point scaled by `1,000,000`) snapshotted at entry/cycle creation time. Live/edited rates never mutate historical records.
4. **Timestamps & Clock Skew Safety:**
   - All timestamps are stored as **UTC ISO-8601 strings** (or Unix epoch milliseconds `INTEGER`) consistently across adapters.
   - `ClockGuard` compares `Date.now()` against `MAX(created_at)` across `audit_log` and `work_logs`.
5. **Primary Keys:**
   - Client-generated **UUIDv7** (time-ordered, offline-safe, collision-free) to support future V2 multi-device sync without PK rewrites.
6. **Zero Hard-Deletes on Financial Records:**
   - Monetary and historical tables carry `is_deleted` (`0` / `1`, soft delete) and `deleted_at` / `deleted_by`.
   - Settled `ledger_entries` are corrected only via linked reversal/adjustment rows (`reverses_entry_id`).
   - Departing staff are marked `status = 'inactive'` rather than deleted.
7. **Effective Dating:**
   - `rate_cards` are never overwritten in place. Changing a rate inserts a new row with `effective_from` (and optionally closes the prior row's `effective_to`), applying forward-only by default.

---

## 2. Entity-Relationship Overview

```mermaid
erDiagram
    COMPANIES ||--o{ FINANCIAL_YEARS : owns
    COMPANIES ||--o{ USERS : has
    COMPANIES ||--o{ ROLES_PERMISSIONS : defines
    COMPANIES ||--o{ EMPLOYEES : employs
    COMPANIES ||--o{ UNITS : defines
    COMPANIES ||--o{ RATE_CARDS : configures
    COMPANIES ||--o{ PAY_CYCLES : runs
    COMPANIES ||--o{ SETTINGS : stores
    COMPANIES ||--o{ BACKUPS_META : tracks

    ROLES_PERMISSIONS ||--o{ USERS : governs
    ROLES_PERMISSIONS ||--o{ EMPLOYEES : categorizes

    FINANCIAL_YEARS ||--o{ PAY_CYCLES : groups
    FINANCIAL_YEARS ||--o{ WORK_LOGS : tags
    FINANCIAL_YEARS ||--o{ LEDGER_ENTRIES : tags

    EMPLOYEES ||--o{ WORK_LOGS : logs
    EMPLOYEES ||--o{ LEDGER_ENTRIES : settles
    EMPLOYEES ||--o{ RATE_CARDS : overrides

    UNITS ||--o{ WORK_LOGS : measures
    UNITS ||--o{ RATE_CARDS : prices

    PAY_CYCLES ||--o{ WORK_LOGS : includes
    PAY_CYCLES ||--o{ LEDGER_ENTRIES : settles

    LEDGER_ENTRIES ||--o{ PAYOUT_SPLITS : paid_via
    LEDGER_ENTRIES ||--o| LEDGER_ENTRIES : reverses
```

---

## 3. Logical Tables

### 3.1 `companies`
Top-level tenant/workspace entity (supports industry templates and optional sample demo workspace).

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `name` | `TEXT NOT NULL` | Legal or display business name |
| `industry_template` | `TEXT` | `manufacturing`, `construction`, `freelance`, `retail`, `corporate`, `custom` |
| `base_currency_code` | `TEXT NOT NULL` | ISO 4217 (e.g., `INR`, `USD`, `EUR`) |
| `currency_minor_scale` | `INTEGER NOT NULL` | Decimal places for minor units (default `2`) |
| `rounding_rule` | `TEXT NOT NULL` | `0.01`, `0.50`, `1.00` |
| `number_locale` | `TEXT NOT NULL` | `indian` (`1,00,000.00`) or `international` (`100,000.00`) |
| `date_format` | `TEXT NOT NULL` | `DD/MM/YYYY` or `MM/DD/YYYY` |
| `default_pay_cycle` | `TEXT NOT NULL` | `daily`, `weekly`, `bi_weekly`, `monthly`, `yearly`, `custom` |
| `is_demo_workspace` | `INTEGER NOT NULL` | `1` if created via "Try with Sample Data" |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.2 `financial_years`
Editable fiscal years with forward rollover integrity.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `label` | `TEXT NOT NULL` | e.g., `FY 2025-26`, `FY 2026-27` |
| `start_date` | `TEXT NOT NULL` | `YYYY-MM-DD` (inclusive) |
| `end_date` | `TEXT NOT NULL` | `YYYY-MM-DD` (inclusive) |
| `is_current` | `INTEGER NOT NULL` | Marks the active default FY (non-current triggers Persistent Active FY Banner) |
| `rollover_recalc_at` | `TEXT` | Timestamp of last atomic rollover recalculation |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

> Note: There is **no hard lock** on past FYs. Edits affecting a prior FY require the **Preview Impact & Confirm Diff Dialog**, execute in an atomic transaction, and log to `audit_log`.

---

### 3.3 `roles_permissions`
RBAC definitions (also used for role-level rate hierarchy matching).

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `name` | `TEXT NOT NULL` | e.g., `Owner`, `Manager`, `Accountant`, `Supervisor`, or custom department/role |
| `can_view_salaries` | `INTEGER NOT NULL` | `0` / `1` |
| `can_log_work` | `INTEGER NOT NULL` | `0` / `1` |
| `can_edit_rates` | `INTEGER NOT NULL` | `0` / `1` |
| `can_give_advances` | `INTEGER NOT NULL` | `0` / `1` |
| `can_edit_past_fy` | `INTEGER NOT NULL` | `0` / `1` |
| `can_export_backup` | `INTEGER NOT NULL` | `0` / `1` |
| `can_manage_users` | `INTEGER NOT NULL` | `0` / `1` |
| `is_system_role` | `INTEGER NOT NULL` | Prevents accidental removal of `Owner` |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.4 `users`
Local operator accounts for RBAC and audit attribution.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `role_id` | `UUID (FK -> roles_permissions.id)` | Assigned RBAC role |
| `display_name` | `TEXT NOT NULL` | Operator name shown in `audit_log` |
| `email` | `TEXT` | Optional (used for Gmail recovery / OAuth linkage) |
| `pin_hash` | `TEXT` | Optional Argon2/PBKDF2 hash (never plaintext) |
| `is_active` | `INTEGER NOT NULL` | `0` / `1` |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.5 `employees`
Workforce directory with soft lifecycle archiving (never deleted once history exists).

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `role_id` | `UUID (FK -> roles_permissions.id)` | Department/role for rate hierarchy |
| `employee_code` | `TEXT NOT NULL` | Unique/soft-warn per company |
| `full_name` | `TEXT NOT NULL` | Display name |
| `phone` | `TEXT` | Soft-warn duplicate check; used for `wa.me` links |
| `kyc_id_ref` | `TEXT` | Optional ID number (soft-warn duplicate check) |
| `work_mode` | `TEXT NOT NULL` | `unit`, `task`, `target`, `hourly`, `attendance`, `fixed`, `hybrid` |
| `pay_cycle_override` | `TEXT` | Nullable; overrides company default |
| `currency_code` | `TEXT NOT NULL` | Default employee settlement currency |
| `base_salary_minor` | `INTEGER NOT NULL` | Default `0`; pro-rated for mid-cycle joiners/exits |
| `joined_on` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `exited_on` | `TEXT` | Nullable `YYYY-MM-DD` |
| `status` | `TEXT NOT NULL` | `active` or `inactive` (archived from daily logging) |
| `notes` | `TEXT` | Optional |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.6 `units`
Configurable output/work units with explicit decimal precision rules.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `code` | `TEXT NOT NULL` | e.g., `PCS`, `KG`, `MTR`, `HR`, `TASK` |
| `name` | `TEXT NOT NULL` | Human label |
| `category` | `TEXT NOT NULL` | `piece`, `weight`, `length`, `time`, `milestone`, `shift` |
| `decimal_places` | `INTEGER NOT NULL` | `0` for pieces, `2` for hours, `3` for kg/meters |
| `is_active` | `INTEGER NOT NULL` | `0` / `1` |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.7 `rate_cards`
Effective-dated rate hierarchy (`Employee > Role/Department > Global Unit`).

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `unit_id` | `UUID (FK -> units.id)` | Measured unit |
| `scope_level` | `TEXT NOT NULL` | `employee`, `role`, or `global` |
| `employee_id` | `UUID (FK -> employees.id)` | Non-null iff `scope_level = 'employee'` |
| `role_id` | `UUID (FK -> roles_permissions.id)` | Non-null iff `scope_level = 'role'` |
| `rate_minor` | `INTEGER NOT NULL` | Integer minor units per 1.0 unit |
| `currency_code` | `TEXT NOT NULL` | ISO 4217 |
| `overtime_multiplier_e2` | `INTEGER` | Scaled ×100 (e.g., `150` = `1.50x`, `200` = `2.00x`) |
| `bonus_tiers_json` | `TEXT` | Optional Zod-validated JSON array of quota tiers |
| `effective_from` | `TEXT NOT NULL` | `YYYY-MM-DD` (forward-only default) |
| `effective_to` | `TEXT` | Nullable `YYYY-MM-DD` |
| `created_by` | `UUID (FK -> users.id)` | Attribution |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601 |

**Unique / Index Constraint:** Index on `(company_id, unit_id, scope_level, employee_id, role_id, effective_from)`.

---

### 3.8 `pay_cycles`
Tracks settlement windows across custom cadences and FY rollovers.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `financial_year_id` | `UUID (FK -> financial_years.id)` | Indexed |
| `label` | `TEXT NOT NULL` | e.g., `Apr 2026`, `Week 14`, `Phase 2 Milestone` |
| `cycle_type` | `TEXT NOT NULL` | `daily`, `weekly`, `bi_weekly`, `monthly`, `yearly`, `custom` |
| `start_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `end_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `status` | `TEXT NOT NULL` | `open`, `settled`, `reopened` |
| `exchange_rate_e6` | `INTEGER NOT NULL` | Locked FX snapshot scaled ×1,000,000 (`1000000` = `1.0`) |
| `settled_at` | `TEXT` | Nullable UTC ISO-8601 |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.9 `work_logs`
Daily / shift / piece / task / hourly output records.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `financial_year_id` | `UUID (FK -> financial_years.id)` | Indexed |
| `pay_cycle_id` | `UUID (FK -> pay_cycles.id)` | Indexed |
| `employee_id` | `UUID (FK -> employees.id)` | Indexed |
| `unit_id` | `UUID (FK -> units.id)` | Indexed |
| `work_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `entry_type` | `TEXT NOT NULL` | `unit`, `task`, `hourly`, `overtime`, `attendance`, `shift` |
| `quantity_scaled` | `INTEGER NOT NULL` | Scaled by `units.decimal_places` |
| `applied_rate_card_id` | `UUID (FK -> rate_cards.id)` | Exact rate record used |
| `applied_rate_minor` | `INTEGER NOT NULL` | Snapshotted rate at log time |
| `currency_code` | `TEXT NOT NULL` | Snapshotted currency |
| `exchange_rate_e6` | `INTEGER NOT NULL` | Locked FX rate snapshot |
| `computed_amount_minor` | `INTEGER NOT NULL` | Exact integer result (no floats) |
| `is_deleted` | `INTEGER NOT NULL` | Soft delete flag (`0` / `1`) |
| `notes` | `TEXT` | Optional |
| `created_by` | `UUID (FK -> users.id)` | Attribution |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.10 `ledger_entries`
Append-only financial ledger driving opening balances, earnings, advances, deductions, and settlements.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `financial_year_id` | `UUID (FK -> financial_years.id)` | Indexed |
| `pay_cycle_id` | `UUID (FK -> pay_cycles.id)` | Indexed |
| `employee_id` | `UUID (FK -> employees.id)` | Indexed |
| `entry_kind` | `TEXT NOT NULL` | `opening_balance`, `fixed_base`, `attendance_adj`, `work_earning`, `overtime`, `target_bonus`, `allowance`, `deduction_statutory`, `deduction_loan_emi`, `advance`, `deduction_fine`, `settlement`, `reversal`, `adjustment` |
| `deduction_priority` | `INTEGER` | `1=statutory/fixed`, `2=loan_emi`, `3=advance`, `4=fine/adjustment` |
| `direction` | `TEXT NOT NULL` | `credit` (increases payable) or `debit` (reduces payable / payout) |
| `amount_minor` | `INTEGER NOT NULL` | Positive integer minor units |
| `currency_code` | `TEXT NOT NULL` | ISO 4217 |
| `exchange_rate_e6` | `INTEGER NOT NULL` | Locked FX snapshot |
| `effective_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `reverses_entry_id` | `UUID (FK -> ledger_entries.id)` | Set on reversal rows (never hard-delete) |
| `is_deleted` | `INTEGER NOT NULL` | Soft delete flag (`0` / `1`) for unpaid drafts only; settled rows use `reversal` |
| `reason` | `TEXT` | Mandatory for reversals, adjustments, or past-FY edits |
| `created_by` | `UUID (FK -> users.id)` | Attribution |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601 |

**Net Payable Formula:**
`Net Payable = Gross Earnings + Bonuses/Allowances - Advances/Deductions + Opening Balance Rollover`

---

### 3.11 `payout_splits`
Supports partial multi-method settlements (e.g., partial Cash + partial Bank/UPI).

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `ledger_entry_id` | `UUID (FK -> ledger_entries.id)` | Must reference a `settlement` row |
| `method` | `TEXT NOT NULL` | `cash`, `upi`, `bank_transfer`, `cheque`, `other` |
| `amount_minor` | `INTEGER NOT NULL` | Positive integer minor units (sum of splits equals settlement `amount_minor`) |
| `reference_id` | `TEXT` | Optional UTR / cheque / bank reference number |
| `paid_at` | `TEXT NOT NULL` | UTC ISO-8601 |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.12 `audit_log`
Immutable, append-only trail of sensitive mutations and past-FY edits. Also anchors `ClockGuard`.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `user_id` | `UUID (FK -> users.id)` | Operator who executed the action |
| `timestamp` | `TEXT NOT NULL` | UTC ISO-8601 (checked by Clock Skew Guard) |
| `entity_type` | `TEXT NOT NULL` | Table/domain name (e.g., `work_logs`, `rate_cards`, `ledger_entries`, `financial_years`) |
| `entity_id` | `UUID NOT NULL` | Target record ID |
| `action` | `TEXT NOT NULL` | `create`, `update`, `soft_delete`, `reverse`, `past_fy_edit`, `restore`, `role_change`, `lock_config` |
| `field_name` | `TEXT` | Specific changed field (when applicable) |
| `old_value` | `TEXT` | Serialized previous value |
| `new_value` | `TEXT` | Serialized new value |
| `reason` | `TEXT` | Required for past-FY edits and manual adjustments |
| `is_past_fy_edit` | `INTEGER NOT NULL` | `1` when affecting a non-current FY or settled cycle |

---

### 3.13 `backups_meta`
Tracks local and Google Drive `.saltrack` snapshots for rolling retention and compare-on-restore dialogs.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Indexed |
| `destination` | `TEXT NOT NULL` | `local_file`, `drive_appdata`, `drive_visible` |
| `remote_file_id` | `TEXT` | Google Drive file ID or local path reference |
| `file_name` | `TEXT NOT NULL` | e.g., `saltrack-2026-04-01T10-30Z.saltrack` |
| `schema_version` | `INTEGER NOT NULL` | Migration version embedded in header |
| `sha256_checksum` | `TEXT NOT NULL` | Hex SHA-256 checksum of encrypted payload |
| `record_counts_json` | `TEXT NOT NULL` | Counts snapshot (`employees`, `work_logs`, `ledger_entries`) for restore diff dialog |
| `size_bytes` | `INTEGER NOT NULL` | Encrypted snapshot size |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601 |

---

### 3.14 `settings`
Company- and device-level preferences stored as Zod-validated JSON values.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID (PK)` | UUIDv7 |
| `company_id` | `UUID (FK -> companies.id)` | Nullable for device-global settings |
| `key` | `TEXT NOT NULL` | e.g., `performance_points_weights`, `whatsapp_template`, `auto_lock_minutes`, `backup_retention_count`, `theme_mode`, `locale`, `overtime_defaults` |
| `value_json` | `TEXT NOT NULL` | Zod-validated JSON payload |
| `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 |

Default `performance_points_weights`:
```json
{
  "target_hit": 40,
  "attendance_consistency": 30,
  "advance_discipline": 20,
  "tenure_role_weight": 10
}
```

---

## 4. Migrations & FY Rollover Integrity

1. **Pre-Migration Encrypted Backup:** Before executing any schema version upgrade (`schema_version -> schema_version + 1`), automatically create a local encrypted `.saltrack` backup.
2. **Atomic Migration Runner:** Run every migration inside a single SQLite transaction (or IndexedDB `rw` transaction). Failed migrations roll back completely and keep the app on the last healthy state.
3. **FY Rollover Recalculation:** When an employer confirms a past-FY edit in the **Preview Impact & Confirm Diff Dialog**:
   - Open an atomic transaction.
   - Apply the change and append immutable `audit_log` rows.
   - Recompute closing balances for the edited FY and cascade `opening_balance` entries forward into subsequent FYs inside the same transaction.
   - Commit only when every impacted balance reconciles to zero drift.
