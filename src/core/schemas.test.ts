import { describe, expect, it } from 'vitest';
import {
  auditLogEntrySchema,
  financialYearSchema,
  minorUnitStringSchema,
  performancePointsWeightsSchema,
  rateCardSchema,
} from './schemas';

describe('Zod Domain Schemas', () => {
  it('enforces exact integer strings for money and scaled values', () => {
    expect(minorUnitStringSchema.safeParse('12550').success).toBe(true);
    expect(minorUnitStringSchema.safeParse('-500').success).toBe(true);
    expect(minorUnitStringSchema.safeParse('125.50').success).toBe(false);
    expect(minorUnitStringSchema.safeParse('1e4').success).toBe(false);
  });

  it('validates financial year date ranges', () => {
    const valid = financialYearSchema.safeParse({
      id: 'fy-1',
      company_id: 'co-1',
      label: 'FY 2026-27',
      start_date: '2026-04-01',
      end_date: '2027-03-31',
      is_current: 1,
      rollover_recalc_at: null,
      is_deleted: 0,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    });
    expect(valid.success).toBe(true);

    const invalid = financialYearSchema.safeParse({
      id: 'fy-2',
      company_id: 'co-1',
      label: 'Invalid FY',
      start_date: '2027-04-01',
      end_date: '2026-03-31',
      is_current: 0,
      rollover_recalc_at: null,
      is_deleted: 0,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    });
    expect(invalid.success).toBe(false);
  });

  it('requires employee_id for employee-scoped rate cards and role_id for role-scoped cards', () => {
    const base = {
      id: 'rc-1',
      company_id: 'co-1',
      unit_id: 'u-1',
      rate_minor: '1500',
      currency_code: 'INR',
      overtime_multiplier_e2: 150,
      bonus_tiers_json: null,
      effective_from: '2026-04-01',
      effective_to: null,
      created_by: 'usr-1',
      is_deleted: 0 as const,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    };

    expect(
      rateCardSchema.safeParse({ ...base, scope_level: 'employee', employee_id: null, role_id: null })
        .success,
    ).toBe(false);
    expect(
      rateCardSchema.safeParse({ ...base, scope_level: 'role', employee_id: null, role_id: null })
        .success,
    ).toBe(false);
    expect(
      rateCardSchema.safeParse({ ...base, scope_level: 'global', employee_id: null, role_id: null })
        .success,
    ).toBe(true);
  });

  it('enforces immutable audit_log rows (is_deleted must be 0)', () => {
    const valid = auditLogEntrySchema.safeParse({
      id: 'aud-1',
      company_id: 'co-1',
      user_id: 'usr-1',
      timestamp: '2026-04-01T10:00:00Z',
      entity_type: 'rate_cards',
      entity_id: 'rc-1',
      action: 'past_fy_edit',
      field_name: 'rate_minor',
      old_value: '1400',
      new_value: '1500',
      reason: 'Correction agreed with contractor',
      is_past_fy_edit: 1,
      is_deleted: 0,
      created_at: '2026-04-01T10:00:00Z',
      updated_at: '2026-04-01T10:00:00Z',
    });
    expect(valid.success).toBe(true);
    expect(
      auditLogEntrySchema.safeParse({
        ...(valid.success ? valid.data : {}),
        is_deleted: 1,
      }).success,
    ).toBe(false);
  });

  it('validates performance points weights sum to 100', () => {
    expect(
      performancePointsWeightsSchema.safeParse({
        target_hit: 40,
        attendance_consistency: 30,
        advance_discipline: 20,
        tenure_role_weight: 10,
      }).success,
    ).toBe(true);

    expect(
      performancePointsWeightsSchema.safeParse({
        target_hit: 50,
        attendance_consistency: 30,
        advance_discipline: 20,
        tenure_role_weight: 10,
      }).success,
    ).toBe(false);
  });
});
