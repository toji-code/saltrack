/**
 * SalTrack Canonical Domain Types
 * Strictly aligned with all 14 logical tables in `docs/DATABASE_SCHEMA.md`.
 *
 * Monetary fields (`*_minor`), scaled quantities (`quantity_scaled`), and locked FX rates
 * (`exchange_rate_e6`) are serialized as exact base-10 integer strings so values remain
 * lossless across JSON, IndexedDB, SQLite/SQLCipher, and beyond Number.MAX_SAFE_INTEGER.
 */

import type { DateFormat, MinorUnitString, NumberLocale, RoundingRule } from './money';

export type UUID = string;
export type ISOTimestamp = string; // UTC ISO-8601
export type ISODate = string; // YYYY-MM-DD
export type BoolFlag = 0 | 1;

export type IndustryTemplate =
  | 'manufacturing'
  | 'construction'
  | 'freelance'
  | 'retail'
  | 'corporate'
  | 'custom';

export type PayCycleType =
  | 'daily'
  | 'weekly'
  | 'bi_weekly'
  | 'monthly'
  | 'yearly'
  | 'custom';

export type WorkMode =
  | 'unit'
  | 'task'
  | 'target'
  | 'hourly'
  | 'attendance'
  | 'fixed'
  | 'hybrid';

export type EmployeeStatus = 'active' | 'inactive';

export type UnitCategory =
  | 'piece'
  | 'weight'
  | 'length'
  | 'time'
  | 'milestone'
  | 'shift';

export type RateScopeLevel = 'employee' | 'role' | 'global';

export type PayCycleStatus = 'open' | 'settled' | 'reopened';

export type WorkLogEntryType =
  | 'unit'
  | 'task'
  | 'hourly'
  | 'overtime'
  | 'attendance'
  | 'shift';

export type WorkLogApprovalStatus = 'pending' | 'approved' | 'rejected';

export type LedgerEntryKind =
  | 'opening_balance'
  | 'fixed_base'
  | 'attendance_adj'
  | 'work_earning'
  | 'overtime'
  | 'target_bonus'
  | 'allowance'
  | 'deduction_statutory'
  | 'deduction_loan_emi'
  | 'advance'
  | 'deduction_fine'
  | 'settlement'
  | 'reversal'
  | 'adjustment';

/** 1=statutory/fixed, 2=loan_emi, 3=advance, 4=fine/adjustment */
export type DeductionPriority = 1 | 2 | 3 | 4;
export type LedgerDirection = 'credit' | 'debit';
export type PayoutMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';

export type AuditAction =
  | 'create'
  | 'update'
  | 'soft_delete'
  | 'reverse'
  | 'past_fy_edit'
  | 'restore'
  | 'role_change'
  | 'lock_config';

export type BackupDestination = 'local_file' | 'drive_appdata' | 'drive_visible';

export type ThemeMode = 'light' | 'dark' | 'high-contrast';

/** 3.1 companies */
export interface Company {
  id: UUID;
  name: string;
  industry_template: IndustryTemplate | null;
  base_currency_code: string;
  currency_minor_scale: number;
  rounding_rule: RoundingRule;
  number_locale: NumberLocale;
  date_format: DateFormat;
  default_pay_cycle: PayCycleType;
  is_demo_workspace: BoolFlag;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.2 financial_years */
export interface FinancialYear {
  id: UUID;
  company_id: UUID;
  label: string;
  start_date: ISODate;
  end_date: ISODate;
  is_current: BoolFlag;
  rollover_recalc_at: ISOTimestamp | null;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.3 roles_permissions */
export interface RolePermissions {
  id: UUID;
  company_id: UUID;
  name: string;
  can_view_salaries: BoolFlag;
  can_log_work: BoolFlag;
  can_edit_rates: BoolFlag;
  can_give_advances: BoolFlag;
  can_edit_past_fy: BoolFlag;
  can_export_backup: BoolFlag;
  can_manage_users: BoolFlag;
  is_system_role: BoolFlag;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.4 users */
export interface User {
  id: UUID;
  company_id: UUID;
  role_id: UUID;
  display_name: string;
  email: string | null;
  pin_hash: string | null;
  is_active: BoolFlag;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.5 employees */
export interface Employee {
  id: UUID;
  company_id: UUID;
  role_id: UUID;
  employee_code: string;
  full_name: string;
  phone: string | null;
  kyc_id_ref: string | null;
  work_mode: WorkMode;
  pay_cycle_override: PayCycleType | null;
  currency_code: string;
  base_salary_minor: MinorUnitString;
  joined_on: ISODate;
  exited_on: ISODate | null;
  status: EmployeeStatus;
  notes: string | null;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.6 units */
export interface Unit {
  id: UUID;
  company_id: UUID;
  code: string;
  name: string;
  category: UnitCategory;
  decimal_places: number;
  is_active: BoolFlag;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.7 rate_cards */
export interface RateCard {
  id: UUID;
  company_id: UUID;
  unit_id: UUID;
  scope_level: RateScopeLevel;
  employee_id: UUID | null;
  role_id: UUID | null;
  rate_minor: MinorUnitString;
  currency_code: string;
  overtime_multiplier_e2: number | null;
  bonus_tiers_json: string | null;
  effective_from: ISODate;
  effective_to: ISODate | null;
  created_by: UUID;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.8 pay_cycles */
export interface PayCycle {
  id: UUID;
  company_id: UUID;
  financial_year_id: UUID;
  label: string;
  cycle_type: PayCycleType;
  start_date: ISODate;
  end_date: ISODate;
  status: PayCycleStatus;
  exchange_rate_e6: MinorUnitString;
  settled_at: ISOTimestamp | null;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.9 work_logs */
export interface WorkLog {
  id: UUID;
  company_id: UUID;
  financial_year_id: UUID;
  pay_cycle_id: UUID;
  employee_id: UUID;
  unit_id: UUID;
  work_date: ISODate;
  entry_type: WorkLogEntryType;
  quantity_scaled: MinorUnitString;
  applied_rate_card_id: UUID;
  applied_rate_minor: MinorUnitString;
  currency_code: string;
  exchange_rate_e6: MinorUnitString;
  computed_amount_minor: MinorUnitString;
  /** Optional supervisor approval state (defaults to 'approved' for backward compatibility). */
  approval_status?: WorkLogApprovalStatus;
  /** Optional rejected/rework quantity deducted before pay (scaled by unit decimal_places). */
  rejected_qty_scaled?: MinorUnitString;
  /** Optional compressed WebP/JPEG proof attachment metadata (Phase 4.2 V2). */
  photo_proof_id?: string;
  photo_proof_hash?: string;
  photo_proof_thumb_data_url?: string;
  is_deleted: BoolFlag;
  notes: string | null;
  created_by: UUID;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.10 ledger_entries */
export interface LedgerEntry {
  id: UUID;
  company_id: UUID;
  financial_year_id: UUID;
  pay_cycle_id: UUID;
  employee_id: UUID;
  entry_kind: LedgerEntryKind;
  deduction_priority: DeductionPriority | null;
  direction: LedgerDirection;
  amount_minor: MinorUnitString;
  currency_code: string;
  exchange_rate_e6: MinorUnitString;
  effective_date: ISODate;
  reverses_entry_id: UUID | null;
  is_deleted: BoolFlag;
  reason: string | null;
  created_by: UUID;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.11 payout_splits */
export interface PayoutSplit {
  id: UUID;
  ledger_entry_id: UUID;
  method: PayoutMethod;
  amount_minor: MinorUnitString;
  reference_id: string | null;
  paid_at: ISOTimestamp;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.12 audit_log (immutable append-only trail; anchors ClockGuard) */
export interface AuditLogEntry {
  id: UUID;
  company_id: UUID;
  user_id: UUID;
  timestamp: ISOTimestamp;
  entity_type: string;
  entity_id: UUID;
  action: AuditAction;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  is_past_fy_edit: BoolFlag;
  is_deleted: 0;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.13 backups_meta */
export interface BackupMeta {
  id: UUID;
  company_id: UUID;
  destination: BackupDestination;
  remote_file_id: string | null;
  file_name: string;
  schema_version: number;
  sha256_checksum: string;
  record_counts_json: string;
  size_bytes: number;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 3.14 settings */
export interface SettingRecord {
  id: UUID;
  company_id: UUID | null;
  key: string;
  value_json: string;
  is_deleted: BoolFlag;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

export interface PerformancePointsWeights {
  target_hit: number;
  attendance_consistency: number;
  advance_discipline: number;
  tenure_role_weight: number;
}

export const DEFAULT_PERFORMANCE_POINTS_WEIGHTS: PerformancePointsWeights = {
  target_hit: 40,
  attendance_consistency: 30,
  advance_discipline: 20,
  tenure_role_weight: 10,
};

export interface RecordCounts {
  companies: number;
  financial_years: number;
  roles_permissions: number;
  users: number;
  employees: number;
  units: number;
  rate_cards: number;
  pay_cycles: number;
  work_logs: number;
  ledger_entries: number;
  payout_splits: number;
  audit_log: number;
  backups_meta: number;
  settings: number;
}

export interface EntityTableMap {
  companies: Company;
  financial_years: FinancialYear;
  roles_permissions: RolePermissions;
  users: User;
  employees: Employee;
  units: Unit;
  rate_cards: RateCard;
  pay_cycles: PayCycle;
  work_logs: WorkLog;
  ledger_entries: LedgerEntry;
  payout_splits: PayoutSplit;
  audit_log: AuditLogEntry;
  backups_meta: BackupMeta;
  settings: SettingRecord;
}

export type TableName = keyof EntityTableMap;
