import { describe, expect, it } from 'vitest';
import { parseEmployeesCsvDryRun, parseWorkLogsCsvDryRun } from './csvImport';
import type { Employee, Unit } from '../core/types';

describe('Bulk CSV Dry-Run Importer (Zod + zero floats)', () => {
  it('parses valid employee CSV rows with quoted fields and exact minor units', () => {
    const csv = [
      'employee_code,full_name,phone,role,work_mode,currency,base_salary,opening_balance,joined_on',
      'EMP-101,"Sharma, Aarav",+919999999999,Operator,hybrid,INR,15000.50,-250.25,2026-04-01',
      'EMP-102,Priya Nair,+918888888888,Specialist,unit,INR,0,100.00,2026-04-02',
    ].join('\r\n');

    const res = parseEmployeesCsvDryRun(csv, { defaultCurrency: 'INR', currencyScale: 2 });
    expect(res.totalRows).toBe(2);
    expect(res.errors).toHaveLength(0);
    expect(res.validRows[0]?.fullName).toBe('Sharma, Aarav');
    expect(res.validRows[0]?.baseSalaryMinor).toBe('1500050');
    expect(res.validRows[0]?.openingBalanceMinor).toBe('-25025');
  });

  it('reports row-level Zod and precision errors cleanly', () => {
    const csv = [
      'employee_code,full_name,work_mode,base_salary,joined_on',
      ',Missing Code,unit,1000,2026-04-01',
      'EMP-BAD,Bad Mode,invalid_mode,1000,not-a-date',
    ].join('\n');

    const res = parseEmployeesCsvDryRun(csv, { defaultCurrency: 'INR' });
    expect(res.validRows).toHaveLength(0);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0]?.rowNumber).toBe(1);
    expect(res.errors[1]?.rowNumber).toBe(2);
  });

  it('validates work log CSV rows against existing employees and unit decimal places', () => {
    const units: Unit[] = [
      {
        id: 'u-kg',
        company_id: 'co-1',
        code: 'KG',
        name: 'Weight',
        category: 'weight',
        decimal_places: 3,
        is_active: 1,
        is_deleted: 0,
        created_at: '2026-04-01T00:00:00Z',
        updated_at: '2026-04-01T00:00:00Z',
      },
    ];
    const employees: Employee[] = [
      {
        id: 'emp-1',
        company_id: 'co-1',
        role_id: 'r-1',
        employee_code: 'EMP-001',
        full_name: 'Aarav',
        phone: null,
        kyc_id_ref: null,
        work_mode: 'unit',
        pay_cycle_override: null,
        currency_code: 'INR',
        base_salary_minor: '0',
        joined_on: '2026-04-01',
        exited_on: null,
        status: 'active',
        notes: null,
        is_deleted: 0,
        created_at: '2026-04-01T00:00:00Z',
        updated_at: '2026-04-01T00:00:00Z',
      },
    ];

    const csv = [
      'employee_code,unit_code,work_date,entry_type,quantity,notes',
      'EMP-001,KG,2026-04-05,unit,12.375,Batch A',
      'EMP-999,PCS,2026-04-05,unit,0,Bad row',
    ].join('\n');

    const res = parseWorkLogsCsvDryRun(csv, { units, employees });
    expect(res.validRows).toHaveLength(1);
    expect(res.validRows[0]?.quantityScaled).toBe('12375');
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]?.rowNumber).toBe(2);
  });
});
