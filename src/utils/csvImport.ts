/**
 * Bulk CSV Import (Dry-Run + Row-Level Zod Validation + Zero Floats)
 * (docs/SCOPE.md Pass 10)
 */

import { z } from 'zod';
import {
  deserializeMinor,
  mulRate,
  parseDecimalToMinor,
  parseScaledQuantity,
} from '../core/money';
import { resolveEffectiveRate } from '../core/payrollEngine';
import { workModeSchema } from '../core/schemas';
import type {
  Employee,
  LedgerEntry,
  PayCycle,
  RateCard,
  RolePermissions,
  Unit,
  WorkLog,
  WorkLogEntryType,
} from '../core/types';
import type { StorageAdapter } from '../storage/adapter';
import { makeEntityId } from '../storage/queries';

export interface CsvRowError {
  rowNumber: number; // 1-based data row number (excluding header)
  messages: string[];
}

export interface DryRunImportResult<T> {
  totalRows: number;
  validRows: T[];
  errors: CsvRowError[];
}

export interface ParsedEmployeeImportRow {
  employeeCode: string;
  fullName: string;
  phone: string | null;
  roleName: string;
  workMode: Employee['work_mode'];
  currencyCode: string;
  baseSalaryMinor: string;
  openingBalanceMinor: string;
  joinedOn: string;
}

export interface ParsedWorkLogImportRow {
  employeeCode: string;
  unitCode: string;
  workDate: string;
  entryType: WorkLogEntryType;
  quantityScaled: string;
  notes: string | null;
}

/** Zero-dependency RFC-4180 CSV parser (handles quoted commas, escaped quotes, CRLF/LF). */
export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, ''); // strip BOM

  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    const next = text.charAt(i + 1);

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function matrixToObjects(csvText: string): Record<string, string>[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];
  const headers = (matrix[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
}

const employeeCsvRowSchema = z.object({
  employee_code: z.string().min(1, 'employee_code is required'),
  full_name: z.string().min(1, 'full_name is required'),
  phone: z.string().optional(),
  role: z.string().optional(),
  work_mode: workModeSchema.default('unit'),
  currency: z.string().length(3, 'currency must be 3-letter ISO code').optional(),
  base_salary: z.string().optional(),
  opening_balance: z.string().optional(),
  joined_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'joined_on must be YYYY-MM-DD')
    .optional(),
});

/** Dry-run validator for Bulk Employee CSV import (zero raw floats). */
export function parseEmployeesCsvDryRun(
  csvText: string,
  options: { defaultCurrency: string; currencyScale?: number; defaultDate?: string },
): DryRunImportResult<ParsedEmployeeImportRow> {
  const rawRows = matrixToObjects(csvText);
  const scale = options.currencyScale ?? 2;
  const defaultDate = options.defaultDate ?? new Date().toISOString().slice(0, 10);

  const validRows: ParsedEmployeeImportRow[] = [];
  const errors: CsvRowError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const normalized = {
      employee_code: raw.employee_code ?? raw.code ?? '',
      full_name: raw.full_name ?? raw.name ?? '',
      phone: raw.phone || undefined,
      role: raw.role || raw.department || undefined,
      work_mode: (raw.work_mode || 'unit').toLowerCase(),
      currency: raw.currency ? raw.currency.toUpperCase() : undefined,
      base_salary: raw.base_salary || undefined,
      opening_balance: raw.opening_balance || undefined,
      joined_on: raw.joined_on || undefined,
    };

    const parsed = employeeCsvRowSchema.safeParse(normalized);
    if (!parsed.success) {
      errors.push({
        rowNumber,
        messages: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const rowErrors: string[] = [];
    let baseSalaryMinor = '0';
    let openingBalanceMinor = '0';

    try {
      if (parsed.data.base_salary) {
        baseSalaryMinor = parseDecimalToMinor(parsed.data.base_salary, scale).toString(10);
      }
    } catch {
      rowErrors.push(`base_salary "${parsed.data.base_salary}" is not a valid decimal amount`);
    }

    try {
      if (parsed.data.opening_balance) {
        openingBalanceMinor = parseDecimalToMinor(parsed.data.opening_balance, scale).toString(10);
      }
    } catch {
      rowErrors.push(
        `opening_balance "${parsed.data.opening_balance}" is not a valid decimal amount`,
      );
    }

    if (rowErrors.length > 0) {
      errors.push({ rowNumber, messages: rowErrors });
      return;
    }

    validRows.push({
      employeeCode: parsed.data.employee_code,
      fullName: parsed.data.full_name,
      phone: parsed.data.phone ?? null,
      roleName: parsed.data.role ?? 'Staff',
      workMode: parsed.data.work_mode,
      currencyCode: parsed.data.currency ?? options.defaultCurrency.toUpperCase(),
      baseSalaryMinor,
      openingBalanceMinor,
      joinedOn: parsed.data.joined_on ?? defaultDate,
    });
  });

  return { totalRows: rawRows.length, validRows, errors };
}

const workLogCsvRowSchema = z.object({
  employee_code: z.string().min(1, 'employee_code is required'),
  unit_code: z.string().min(1, 'unit_code is required'),
  work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'work_date must be YYYY-MM-DD'),
  entry_type: z
    .enum(['unit', 'task', 'hourly', 'overtime', 'attendance', 'shift'])
    .default('unit'),
  quantity: z.string().min(1, 'quantity is required'),
  notes: z.string().optional(),
});

/** Dry-run validator for Bulk Work Log CSV import (resolves unit decimal precision). */
export function parseWorkLogsCsvDryRun(
  csvText: string,
  options: { units: readonly Unit[]; employees: readonly Employee[] },
): DryRunImportResult<ParsedWorkLogImportRow> {
  const rawRows = matrixToObjects(csvText);
  const unitByCode = new Map(options.units.map((u) => [u.code.toUpperCase(), u]));
  const empByCode = new Map(options.employees.map((e) => [e.employee_code.toUpperCase(), e]));

  const validRows: ParsedWorkLogImportRow[] = [];
  const errors: CsvRowError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const parsed = workLogCsvRowSchema.safeParse({
      employee_code: raw.employee_code ?? raw.code ?? '',
      unit_code: (raw.unit_code ?? raw.unit ?? '').toUpperCase(),
      work_date: raw.work_date ?? raw.date ?? '',
      entry_type: (raw.entry_type || 'unit').toLowerCase(),
      quantity: raw.quantity ?? raw.qty ?? '',
      notes: raw.notes || undefined,
    });

    if (!parsed.success) {
      errors.push({
        rowNumber,
        messages: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const rowErrors: string[] = [];
    if (!empByCode.has(parsed.data.employee_code.toUpperCase())) {
      rowErrors.push(`employee_code "${parsed.data.employee_code}" not found`);
    }
    const unit = unitByCode.get(parsed.data.unit_code.toUpperCase());
    if (!unit) {
      rowErrors.push(`unit_code "${parsed.data.unit_code}" not found`);
    }

    let quantityScaled = '0';
    if (unit) {
      try {
        const q = parseScaledQuantity(parsed.data.quantity, unit.decimal_places);
        if (q <= 0n) rowErrors.push('quantity must be greater than zero');
        quantityScaled = q.toString(10);
      } catch {
        rowErrors.push(`quantity "${parsed.data.quantity}" is not a valid number`);
      }
    }

    if (rowErrors.length > 0) {
      errors.push({ rowNumber, messages: rowErrors });
      return;
    }

    validRows.push({
      employeeCode: parsed.data.employee_code,
      unitCode: parsed.data.unit_code,
      workDate: parsed.data.work_date,
      entryType: parsed.data.entry_type,
      quantityScaled,
      notes: parsed.data.notes ?? null,
    });
  });

  return { totalRows: rawRows.length, validRows, errors };
}

/** Atomically commits validated Employee rows (+ optional opening balances) inside `withTransaction()`. */
export async function commitEmployeesImport(params: {
  adapter: StorageAdapter;
  rows: readonly ParsedEmployeeImportRow[];
  companyId: string;
  activeFyId: string;
  payCycleId: string;
  roles: readonly RolePermissions[];
  actorUserId: string;
  nowIso?: string;
}): Promise<{ insertedEmployees: number; insertedOpenings: number }> {
  const now = params.nowIso ?? new Date().toISOString();
  const roleByName = new Map(params.roles.map((r) => [r.name.toLowerCase(), r.id]));
  const fallbackRoleId = params.roles[1]?.id ?? params.roles[0]?.id ?? 'role-staff';

  const employees: Employee[] = [];
  const openings: LedgerEntry[] = [];

  for (const row of params.rows) {
    const empId = makeEntityId('emp');
    employees.push({
      id: empId,
      company_id: params.companyId,
      role_id: roleByName.get(row.roleName.toLowerCase()) ?? fallbackRoleId,
      employee_code: row.employeeCode,
      full_name: row.fullName,
      phone: row.phone,
      kyc_id_ref: null,
      work_mode: row.workMode,
      pay_cycle_override: null,
      currency_code: row.currencyCode,
      base_salary_minor: row.baseSalaryMinor,
      joined_on: row.joinedOn,
      exited_on: null,
      status: 'active',
      notes: 'Imported via CSV',
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    });

    const openBig = deserializeMinor(row.openingBalanceMinor);
    if (openBig !== 0n) {
      openings.push({
        id: makeEntityId('led'),
        company_id: params.companyId,
        financial_year_id: params.activeFyId,
        pay_cycle_id: params.payCycleId,
        employee_id: empId,
        entry_kind: 'opening_balance',
        deduction_priority: null,
        direction: openBig >= 0n ? 'credit' : 'debit',
        amount_minor: (openBig >= 0n ? openBig : -openBig).toString(10),
        currency_code: row.currencyCode,
        exchange_rate_e6: '1000000',
        effective_date: row.joinedOn,
        reverses_entry_id: null,
        is_deleted: 0,
        reason: 'Opening balance imported via CSV',
        created_by: params.actorUserId,
        created_at: now,
        updated_at: now,
      });
    }
  }

  await params.adapter.withTransaction(['employees', 'ledger_entries'], async () => {
    await params.adapter.employees.upsertMany(employees);
    if (openings.length > 0) {
      await params.adapter.ledgerEntries.upsertMany(openings);
    }
  });

  return { insertedEmployees: employees.length, insertedOpenings: openings.length };
}

/** Atomically commits validated Work Log rows resolving effective rates deterministically. */
export async function commitWorkLogsImport(params: {
  adapter: StorageAdapter;
  rows: readonly ParsedWorkLogImportRow[];
  companyId: string;
  activeFyId: string;
  payCycle: PayCycle;
  employees: readonly Employee[];
  units: readonly Unit[];
  rateCards: readonly RateCard[];
  actorUserId: string;
  nowIso?: string;
}): Promise<{ inserted: number; skippedNoRate: number }> {
  const now = params.nowIso ?? new Date().toISOString();
  const empByCode = new Map(params.employees.map((e) => [e.employee_code.toUpperCase(), e]));
  const unitByCode = new Map(params.units.map((u) => [u.code.toUpperCase(), u]));
  const logs: WorkLog[] = [];
  let skippedNoRate = 0;

  for (const row of params.rows) {
    const emp = empByCode.get(row.employeeCode.toUpperCase());
    const unit = unitByCode.get(row.unitCode.toUpperCase());
    if (!emp || !unit) continue;

    const rc = resolveEffectiveRate({
      rateCards: params.rateCards,
      unitId: unit.id,
      employeeId: emp.id,
      roleId: emp.role_id,
      asOfDate: row.workDate,
    });
    if (!rc) {
      skippedNoRate += 1;
      continue;
    }

    const qtyScaled = deserializeMinor(row.quantityScaled);
    const grossMinor = mulRate(qtyScaled, unit.decimal_places, deserializeMinor(rc.rate_minor));
    logs.push({
      id: makeEntityId('wl'),
      company_id: params.companyId,
      financial_year_id: params.activeFyId,
      pay_cycle_id: params.payCycle.id,
      employee_id: emp.id,
      unit_id: unit.id,
      work_date: row.workDate,
      entry_type: row.entryType,
      quantity_scaled: row.quantityScaled,
      applied_rate_card_id: rc.id,
      applied_rate_minor: rc.rate_minor,
      currency_code: rc.currency_code,
      exchange_rate_e6: params.payCycle.exchange_rate_e6,
      computed_amount_minor: grossMinor.toString(10),
      is_deleted: 0,
      notes: row.notes ?? 'Imported via CSV',
      created_by: params.actorUserId,
      created_at: now,
      updated_at: now,
    });
  }

  if (logs.length > 0) {
    await params.adapter.withTransaction(['work_logs'], async () => {
      await params.adapter.workLogs.upsertMany(logs);
    });
  }

  return { inserted: logs.length, skippedNoRate };
}
