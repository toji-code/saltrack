/**
 * SalTrack Zod Validation Schemas
 * Strictly aligned with `src/core/types.ts` and `docs/DATABASE_SCHEMA.md`.
 */

import { z } from 'zod';

const ISO_DATE_SCHEMA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');
const ISO_TIMESTAMP_SCHEMA = z.string().min(10, 'Expected UTC ISO-8601 timestamp');
const UUID_SCHEMA = z.string().min(1, 'ID is required');
const BOOL_FLAG_SCHEMA = z.union([z.literal(0), z.literal(1)]);
const CURRENCY_CODE_SCHEMA = z
  .string()
  .length(3, 'ISO 4217 3-letter currency code required')
  .transform((v) => v.toUpperCase());

/** Exact base-10 integer string (zero floats). */
export const minorUnitStringSchema = z
  .string()
  .regex(/^-?\d+$/, 'Monetary/scaled integer must be an exact base-10 integer string');

/** Positive base-10 integer string (> 0). */
export const positiveMinorUnitStringSchema = z
  .string()
  .regex(/^\d+$/, 'Must be a non-negative integer string')
  .refine((v) => BigInt(v) > 0n, 'Amount must be greater than zero');

export const roundingRuleSchema = z.enum(['0.01', '0.50', '1', '1.00']);
export const numberLocaleSchema = z.enum(['indian', 'international']);
export const dateFormatSchema = z.enum(['DD/MM/YYYY', 'MM/DD/YYYY']);
export const themeModeSchema = z.enum(['light', 'dark', 'high-contrast']);

export const industryTemplateSchema = z.enum([
  'manufacturing',
  'construction',
  'freelance',
  'retail',
  'corporate',
  'custom',
]);

export const payCycleTypeSchema = z.enum([
  'daily',
  'weekly',
  'bi_weekly',
  'monthly',
  'yearly',
  'custom',
]);

export const workModeSchema = z.enum([
  'unit',
  'task',
  'target',
  'hourly',
  'attendance',
  'fixed',
  'hybrid',
]);

export const employeeStatusSchema = z.enum(['active', 'inactive']);
export const unitCategorySchema = z.enum(['piece', 'weight', 'length', 'time', 'milestone', 'shift']);
export const rateScopeLevelSchema = z.enum(['employee', 'role', 'global']);
export const payCycleStatusSchema = z.enum(['open', 'settled', 'reopened']);
export const workLogEntryTypeSchema = z.enum([
  'unit',
  'task',
  'hourly',
  'overtime',
  'attendance',
  'shift',
]);
export const workLogApprovalStatusSchema = z.enum(['pending', 'approved', 'rejected']);

export const ledgerEntryKindSchema = z.enum([
  'opening_balance',
  'fixed_base',
  'attendance_adj',
  'work_earning',
  'overtime',
  'target_bonus',
  'allowance',
  'deduction_statutory',
  'deduction_loan_emi',
  'advance',
  'deduction_fine',
  'settlement',
  'reversal',
  'adjustment',
]);

export const deductionPrioritySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

export const ledgerDirectionSchema = z.enum(['credit', 'debit']);
export const payoutMethodSchema = z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'other']);
export const auditActionSchema = z.enum([
  'create',
  'update',
  'soft_delete',
  'reverse',
  'past_fy_edit',
  'restore',
  'role_change',
  'lock_config',
]);
export const backupDestinationSchema = z.enum(['local_file', 'drive_appdata', 'drive_visible']);

export const bonusTierSchema = z.object({
  threshold_qty_scaled: minorUnitStringSchema,
  bonus_minor: minorUnitStringSchema,
});

/** 3.1 companies */
export const companySchema = z.object({
  id: UUID_SCHEMA,
  name: z.string().min(1).max(160),
  industry_template: industryTemplateSchema.nullable(),
  base_currency_code: CURRENCY_CODE_SCHEMA,
  currency_minor_scale: z.number().int().min(0).max(4),
  rounding_rule: roundingRuleSchema,
  number_locale: numberLocaleSchema,
  date_format: dateFormatSchema,
  default_pay_cycle: payCycleTypeSchema,
  is_demo_workspace: BOOL_FLAG_SCHEMA,
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.2 financial_years */
export const financialYearSchema = z
  .object({
    id: UUID_SCHEMA,
    company_id: UUID_SCHEMA,
    label: z.string().min(1).max(60),
    start_date: ISO_DATE_SCHEMA,
    end_date: ISO_DATE_SCHEMA,
    is_current: BOOL_FLAG_SCHEMA,
    rollover_recalc_at: ISO_TIMESTAMP_SCHEMA.nullable(),
    is_deleted: BOOL_FLAG_SCHEMA,
    created_at: ISO_TIMESTAMP_SCHEMA,
    updated_at: ISO_TIMESTAMP_SCHEMA,
  })
  .refine((fy) => fy.start_date <= fy.end_date, {
    message: 'start_date must be on or before end_date',
    path: ['end_date'],
  });

/** 3.3 roles_permissions */
export const rolePermissionsSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  name: z.string().min(1).max(80),
  can_view_salaries: BOOL_FLAG_SCHEMA,
  can_log_work: BOOL_FLAG_SCHEMA,
  can_edit_rates: BOOL_FLAG_SCHEMA,
  can_give_advances: BOOL_FLAG_SCHEMA,
  can_edit_past_fy: BOOL_FLAG_SCHEMA,
  can_export_backup: BOOL_FLAG_SCHEMA,
  can_manage_users: BOOL_FLAG_SCHEMA,
  is_system_role: BOOL_FLAG_SCHEMA,
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.4 users */
export const userSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  role_id: UUID_SCHEMA,
  display_name: z.string().min(1).max(120),
  email: z.string().email().nullable(),
  pin_hash: z.string().nullable(),
  is_active: BOOL_FLAG_SCHEMA,
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.5 employees */
export const employeeSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  role_id: UUID_SCHEMA,
  employee_code: z.string().min(1).max(40),
  full_name: z.string().min(1).max(160),
  phone: z.string().max(32).nullable(),
  kyc_id_ref: z.string().max(80).nullable(),
  work_mode: workModeSchema,
  pay_cycle_override: payCycleTypeSchema.nullable(),
  currency_code: CURRENCY_CODE_SCHEMA,
  base_salary_minor: minorUnitStringSchema,
  joined_on: ISO_DATE_SCHEMA,
  exited_on: ISO_DATE_SCHEMA.nullable(),
  status: employeeStatusSchema,
  notes: z.string().max(1000).nullable(),
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.6 units */
export const unitSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(80),
  category: unitCategorySchema,
  decimal_places: z.number().int().min(0).max(4),
  is_active: BOOL_FLAG_SCHEMA,
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.7 rate_cards */
export const rateCardSchema = z
  .object({
    id: UUID_SCHEMA,
    company_id: UUID_SCHEMA,
    unit_id: UUID_SCHEMA,
    scope_level: rateScopeLevelSchema,
    employee_id: UUID_SCHEMA.nullable(),
    role_id: UUID_SCHEMA.nullable(),
    rate_minor: minorUnitStringSchema,
    currency_code: CURRENCY_CODE_SCHEMA,
    overtime_multiplier_e2: z.number().int().min(100).max(500).nullable(),
    bonus_tiers_json: z.string().nullable(),
    effective_from: ISO_DATE_SCHEMA,
    effective_to: ISO_DATE_SCHEMA.nullable(),
    created_by: UUID_SCHEMA,
    is_deleted: BOOL_FLAG_SCHEMA,
    created_at: ISO_TIMESTAMP_SCHEMA,
    updated_at: ISO_TIMESTAMP_SCHEMA,
  })
  .superRefine((rc, ctx) => {
    if (rc.scope_level === 'employee' && !rc.employee_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'employee_id is required when scope_level is employee',
        path: ['employee_id'],
      });
    }
    if (rc.scope_level === 'role' && !rc.role_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'role_id is required when scope_level is role',
        path: ['role_id'],
      });
    }
    if (rc.effective_to && rc.effective_to < rc.effective_from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effective_to cannot be before effective_from',
        path: ['effective_to'],
      });
    }
  });

/** 3.8 pay_cycles */
export const payCycleSchema = z
  .object({
    id: UUID_SCHEMA,
    company_id: UUID_SCHEMA,
    financial_year_id: UUID_SCHEMA,
    label: z.string().min(1).max(80),
    cycle_type: payCycleTypeSchema,
    start_date: ISO_DATE_SCHEMA,
    end_date: ISO_DATE_SCHEMA,
    status: payCycleStatusSchema,
    exchange_rate_e6: positiveMinorUnitStringSchema,
    settled_at: ISO_TIMESTAMP_SCHEMA.nullable(),
    is_deleted: BOOL_FLAG_SCHEMA,
    created_at: ISO_TIMESTAMP_SCHEMA,
    updated_at: ISO_TIMESTAMP_SCHEMA,
  })
  .refine((pc) => pc.start_date <= pc.end_date, {
    message: 'start_date must be on or before end_date',
    path: ['end_date'],
  });

/** 3.9 work_logs */
export const workLogSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  financial_year_id: UUID_SCHEMA,
  pay_cycle_id: UUID_SCHEMA,
  employee_id: UUID_SCHEMA,
  unit_id: UUID_SCHEMA,
  work_date: ISO_DATE_SCHEMA,
  entry_type: workLogEntryTypeSchema,
  quantity_scaled: minorUnitStringSchema,
  applied_rate_card_id: UUID_SCHEMA,
  applied_rate_minor: minorUnitStringSchema,
  currency_code: CURRENCY_CODE_SCHEMA,
  exchange_rate_e6: positiveMinorUnitStringSchema,
  computed_amount_minor: minorUnitStringSchema,
  approval_status: workLogApprovalStatusSchema.optional().default('approved'),
  rejected_qty_scaled: minorUnitStringSchema.optional().default('0'),
  photo_proof_id: z.string().optional(),
  photo_proof_hash: z.string().optional(),
  photo_proof_thumb_data_url: z.string().optional(),
  is_deleted: BOOL_FLAG_SCHEMA,
  notes: z.string().max(1000).nullable(),
  created_by: UUID_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.10 ledger_entries */
export const ledgerEntrySchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  financial_year_id: UUID_SCHEMA,
  pay_cycle_id: UUID_SCHEMA,
  employee_id: UUID_SCHEMA,
  entry_kind: ledgerEntryKindSchema,
  deduction_priority: deductionPrioritySchema.nullable(),
  direction: ledgerDirectionSchema,
  amount_minor: positiveMinorUnitStringSchema,
  currency_code: CURRENCY_CODE_SCHEMA,
  exchange_rate_e6: positiveMinorUnitStringSchema,
  effective_date: ISO_DATE_SCHEMA,
  reverses_entry_id: UUID_SCHEMA.nullable(),
  is_deleted: BOOL_FLAG_SCHEMA,
  reason: z.string().max(1000).nullable(),
  created_by: UUID_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.11 payout_splits */
export const payoutSplitSchema = z.object({
  id: UUID_SCHEMA,
  ledger_entry_id: UUID_SCHEMA,
  method: payoutMethodSchema,
  amount_minor: positiveMinorUnitStringSchema,
  reference_id: z.string().max(120).nullable(),
  paid_at: ISO_TIMESTAMP_SCHEMA,
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.12 audit_log */
export const auditLogEntrySchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  user_id: UUID_SCHEMA,
  timestamp: ISO_TIMESTAMP_SCHEMA,
  entity_type: z.string().min(1).max(60),
  entity_id: UUID_SCHEMA,
  action: auditActionSchema,
  field_name: z.string().max(80).nullable(),
  old_value: z.string().nullable(),
  new_value: z.string().nullable(),
  reason: z.string().max(1000).nullable(),
  is_past_fy_edit: BOOL_FLAG_SCHEMA,
  is_deleted: z.literal(0),
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.13 backups_meta */
export const backupMetaSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA,
  destination: backupDestinationSchema,
  remote_file_id: z.string().nullable(),
  file_name: z.string().min(1).max(255),
  schema_version: z.number().int().min(1),
  sha256_checksum: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Expected 64-hex SHA-256 digest'),
  record_counts_json: z.string(),
  size_bytes: z.number().int().min(0),
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

/** 3.14 settings */
export const settingRecordSchema = z.object({
  id: UUID_SCHEMA,
  company_id: UUID_SCHEMA.nullable(),
  key: z.string().min(1).max(120),
  value_json: z.string(),
  is_deleted: BOOL_FLAG_SCHEMA,
  created_at: ISO_TIMESTAMP_SCHEMA,
  updated_at: ISO_TIMESTAMP_SCHEMA,
});

export const performancePointsWeightsSchema = z
  .object({
    target_hit: z.number().min(0).max(100),
    attendance_consistency: z.number().min(0).max(100),
    advance_discipline: z.number().min(0).max(100),
    tenure_role_weight: z.number().min(0).max(100),
  })
  .refine(
    (w) =>
      Math.abs(
        w.target_hit + w.attendance_consistency + w.advance_discipline + w.tenure_role_weight - 100,
      ) < 0.0001,
    { message: 'Performance points weights must sum to 100' },
  );
