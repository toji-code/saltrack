/**
 * SalTrack Industry Templates & 1-Click Sample Workspace Seeder
 *
 * Implements (docs/SCOPE.md Pass 10):
 * - 5 pre-built industry presets:
 *   1. Manufacturing / Piece-Rate
 *   2. Construction / Contracting
 *   3. Freelance / Task-Based
 *   4. Retail / Shift-Based
 *   5. Corporate / Salaried
 * - 1-Click `seedSampleWorkspace(adapter, templateId)` helper for instant exploration.
 */

import { ALL_TABLES, type StorageAdapter } from '../storage/adapter';
import type {
  Company,
  Employee,
  FinancialYear,
  IndustryTemplate,
  LedgerEntry,
  PayCycle,
  PayCycleType,
  RateCard,
  RolePermissions,
  SettingRecord,
  Unit,
  UnitCategory,
  User,
  WorkLog,
  WorkMode,
} from './types';
import { DEFAULT_PERFORMANCE_POINTS_WEIGHTS } from './types';

export interface IndustryPreset {
  id: Exclude<IndustryTemplate, 'custom'>;
  name: string;
  description: string;
  defaultWorkMode: WorkMode;
  defaultPayCycle: PayCycleType;
  sampleUnits: readonly { code: string; name: string; category: UnitCategory; decimalPlaces: number; defaultRateMinor: string }[];
  sampleRoleName: string;
}

export const INDUSTRY_PRESETS: readonly IndustryPreset[] = [
  {
    id: 'manufacturing',
    name: 'Manufacturing / Piece-Rate',
    description: 'Unit/piece output, weight/length logs, shift allowances, and weekly or monthly settlements.',
    defaultWorkMode: 'unit',
    defaultPayCycle: 'weekly',
    sampleUnits: [
      { code: 'PCS', name: 'Pieces Produced', category: 'piece', decimalPlaces: 0, defaultRateMinor: '1850' },
      { code: 'KG', name: 'Processed Weight (kg)', category: 'weight', decimalPlaces: 3, defaultRateMinor: '1240' },
    ],
    sampleRoleName: 'Machine Operator',
  },
  {
    id: 'construction',
    name: 'Construction / Contracting',
    description: 'Site shifts, milestone tasks, overtime hours, and contractor advance tracking.',
    defaultWorkMode: 'hybrid',
    defaultPayCycle: 'bi_weekly',
    sampleUnits: [
      { code: 'SHIFT', name: 'Site Shift', category: 'shift', decimalPlaces: 0, defaultRateMinor: '65000' },
      { code: 'HR', name: 'Overtime Hour', category: 'time', decimalPlaces: 2, defaultRateMinor: '12000' },
    ],
    sampleRoleName: 'Site Technician',
  },
  {
    id: 'freelance',
    name: 'Freelance / Task-Based',
    description: 'Deliverable milestones, project sprints, multi-currency rates, and custom payout cycles.',
    defaultWorkMode: 'task',
    defaultPayCycle: 'custom',
    sampleUnits: [
      { code: 'TASK', name: 'Completed Deliverable', category: 'milestone', decimalPlaces: 0, defaultRateMinor: '250000' },
      { code: 'HR', name: 'Consulting Hour', category: 'time', decimalPlaces: 2, defaultRateMinor: '5000' },
    ],
    sampleRoleName: 'Specialist',
  },
  {
    id: 'retail',
    name: 'Retail / Shift-Based',
    description: 'Daily shifts, store sales target bonuses, and staff advance deductions.',
    defaultWorkMode: 'attendance',
    defaultPayCycle: 'monthly',
    sampleUnits: [
      { code: 'SHIFT', name: 'Store Shift', category: 'shift', decimalPlaces: 0, defaultRateMinor: '55000' },
    ],
    sampleRoleName: 'Store Associate',
  },
  {
    id: 'corporate',
    name: 'Corporate / Salaried',
    description: 'Fixed pro-rated monthly salaries with allowances, loans/EMIs, and attendance adjustments.',
    defaultWorkMode: 'fixed',
    defaultPayCycle: 'monthly',
    sampleUnits: [
      { code: 'DAY', name: 'Working Day', category: 'shift', decimalPlaces: 0, defaultRateMinor: '150000' },
    ],
    sampleRoleName: 'Staff Member',
  },
];

function makeId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

/**
 * Seeds a complete, realistic demo workspace into the provided `StorageAdapter`
 * inside a single atomic transaction.
 */
export async function seedSampleWorkspace(
  adapter: StorageAdapter,
  presetId: Exclude<IndustryTemplate, 'custom'> = 'manufacturing',
  nowIso: string = new Date().toISOString(),
): Promise<{ companyId: string; financialYearId: string; employeeCount: number }> {
  const preset = INDUSTRY_PRESETS.find((p) => p.id === presetId) ?? INDUSTRY_PRESETS[0]!;
  const companyId = makeId('co');
  const ownerRoleId = makeId('role-owner');
  const staffRoleId = makeId('role-staff');
  const ownerUserId = makeId('usr-owner');
  const pastFyId = makeId('fy-2025-26');
  const currentFyId = makeId('fy-2026-27');
  const cycleId = makeId('cyc-apr-2026');

  const company: Company = {
    id: companyId,
    name: `Saltrix Demo (${preset.name})`,
    industry_template: preset.id,
    base_currency_code: preset.id === 'freelance' ? 'USD' : 'INR',
    currency_minor_scale: 2,
    rounding_rule: '0.01',
    number_locale: preset.id === 'freelance' ? 'international' : 'indian',
    date_format: 'DD/MM/YYYY',
    default_pay_cycle: preset.defaultPayCycle,
    is_demo_workspace: 1,
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const roles: RolePermissions[] = [
    {
      id: ownerRoleId,
      company_id: companyId,
      name: 'Owner',
      can_view_salaries: 1,
      can_log_work: 1,
      can_edit_rates: 1,
      can_give_advances: 1,
      can_edit_past_fy: 1,
      can_export_backup: 1,
      can_manage_users: 1,
      is_system_role: 1,
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: staffRoleId,
      company_id: companyId,
      name: preset.sampleRoleName,
      can_view_salaries: 0,
      can_log_work: 1,
      can_edit_rates: 0,
      can_give_advances: 0,
      can_edit_past_fy: 0,
      can_export_backup: 0,
      can_manage_users: 0,
      is_system_role: 0,
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const ownerUser: User = {
    id: ownerUserId,
    company_id: companyId,
    role_id: ownerRoleId,
    display_name: 'Demo Owner',
    email: null,
    pin_hash: null,
    is_active: 1,
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const financialYears: FinancialYear[] = [
    {
      id: pastFyId,
      company_id: companyId,
      label: 'FY 2025-26',
      start_date: '2025-04-01',
      end_date: '2026-03-31',
      is_current: 0,
      rollover_recalc_at: null,
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: currentFyId,
      company_id: companyId,
      label: 'FY 2026-27',
      start_date: '2026-04-01',
      end_date: '2027-03-31',
      is_current: 1,
      rollover_recalc_at: null,
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const units: Unit[] = preset.sampleUnits.map((u) => ({
    id: makeId(`unit-${u.code.toLowerCase()}`),
    company_id: companyId,
    code: u.code,
    name: u.name,
    category: u.category,
    decimal_places: u.decimalPlaces,
    is_active: 1,
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  }));

  const primaryUnit = units[0]!;
  const rateCards: RateCard[] = units.map((unit, idx) => ({
    id: makeId('rc'),
    company_id: companyId,
    unit_id: unit.id,
    scope_level: 'global',
    employee_id: null,
    role_id: null,
    rate_minor: preset.sampleUnits[idx]?.defaultRateMinor ?? '1000',
    currency_code: company.base_currency_code,
    overtime_multiplier_e2: 150,
    bonus_tiers_json: null,
    effective_from: '2026-04-01',
    effective_to: null,
    created_by: ownerUserId,
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  }));

  const emp1Id = makeId('emp-01');
  const emp2Id = makeId('emp-02');
  const employees: Employee[] = [
    {
      id: emp1Id,
      company_id: companyId,
      role_id: staffRoleId,
      employee_code: 'EMP-001',
      full_name: 'Aarav Sharma',
      phone: '+919000000001',
      kyc_id_ref: null,
      work_mode: preset.defaultWorkMode,
      pay_cycle_override: null,
      currency_code: company.base_currency_code,
      base_salary_minor: preset.defaultWorkMode === 'fixed' ? '3500000' : '0',
      joined_on: '2025-06-01',
      exited_on: null,
      status: 'active',
      notes: 'Sample active employee',
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: emp2Id,
      company_id: companyId,
      role_id: staffRoleId,
      employee_code: 'EMP-002',
      full_name: 'Priya Nair',
      phone: '+919000000002',
      kyc_id_ref: null,
      work_mode: preset.defaultWorkMode,
      pay_cycle_override: null,
      currency_code: company.base_currency_code,
      base_salary_minor: preset.defaultWorkMode === 'fixed' ? '3200000' : '0',
      joined_on: '2026-01-15',
      exited_on: null,
      status: 'active',
      notes: 'Sample active employee',
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const payCycle: PayCycle = {
    id: cycleId,
    company_id: companyId,
    financial_year_id: currentFyId,
    label: 'Apr 2026',
    cycle_type: preset.defaultPayCycle,
    start_date: '2026-04-01',
    end_date: '2026-04-30',
    status: 'open',
    exchange_rate_e6: '1000000',
    settled_at: null,
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const sampleLog: WorkLog = {
    id: makeId('wl'),
    company_id: companyId,
    financial_year_id: currentFyId,
    pay_cycle_id: cycleId,
    employee_id: emp1Id,
    unit_id: primaryUnit.id,
    work_date: '2026-04-02',
    entry_type: preset.defaultWorkMode === 'task' ? 'task' : 'unit',
    quantity_scaled: '25',
    applied_rate_card_id: rateCards[0]!.id,
    applied_rate_minor: rateCards[0]!.rate_minor,
    currency_code: company.base_currency_code,
    exchange_rate_e6: '1000000',
    computed_amount_minor: (25n * BigInt(rateCards[0]!.rate_minor)).toString(10),
    is_deleted: 0,
    notes: 'Sample seeded work log',
    created_by: ownerUserId,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const sampleAdvance: LedgerEntry = {
    id: makeId('led'),
    company_id: companyId,
    financial_year_id: currentFyId,
    pay_cycle_id: cycleId,
    employee_id: emp1Id,
    entry_kind: 'advance',
    deduction_priority: 3,
    direction: 'debit',
    amount_minor: '10000',
    currency_code: company.base_currency_code,
    exchange_rate_e6: '1000000',
    effective_date: '2026-04-05',
    reverses_entry_id: null,
    is_deleted: 0,
    reason: 'Sample mid-cycle cash advance',
    created_by: ownerUserId,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const weightsSetting: SettingRecord = {
    id: makeId('set'),
    company_id: companyId,
    key: 'performance_points_weights',
    value_json: JSON.stringify(DEFAULT_PERFORMANCE_POINTS_WEIGHTS),
    is_deleted: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await adapter.withTransaction(ALL_TABLES, async () => {
    await adapter.companies.upsert(company);
    await adapter.rolesPermissions.upsertMany(roles);
    await adapter.users.upsert(ownerUser);
    await adapter.financialYears.upsertMany(financialYears);
    await adapter.units.upsertMany(units);
    await adapter.rateCards.upsertMany(rateCards);
    await adapter.employees.upsertMany(employees);
    await adapter.payCycles.upsert(payCycle);
    await adapter.workLogs.upsert(sampleLog);
    await adapter.ledgerEntries.upsert(sampleAdvance);
    await adapter.settings.upsert(weightsSetting);
  });

  return {
    companyId,
    financialYearId: currentFyId,
    employeeCount: employees.length,
  };
}
