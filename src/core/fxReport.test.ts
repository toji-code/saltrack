import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORWARD_FX_RATES_E6,
  consolidateLedgerEntries,
  consolidateWorkLogs,
  resolveForwardRateE6,
} from './fxReport';
import { parseDecimalToMinor, parseExchangeRateE6 } from './money';
import type { LedgerEntry, WorkLog } from './types';

function makeWorkLog(
  id: string,
  currencyCode: string,
  amountDecimal: string,
  rateDecimal: string,
): WorkLog {
  return {
    id,
    company_id: 'co-1',
    financial_year_id: 'fy-1',
    pay_cycle_id: 'cyc-1',
    employee_id: 'emp-1',
    unit_id: 'u-1',
    work_date: '2026-04-10',
    entry_type: 'task',
    quantity_scaled: '1',
    applied_rate_card_id: 'rc-1',
    applied_rate_minor: parseDecimalToMinor(amountDecimal, 2).toString(10),
    currency_code: currencyCode,
    exchange_rate_e6: parseExchangeRateE6(rateDecimal).toString(10),
    computed_amount_minor: parseDecimalToMinor(amountDecimal, 2).toString(10),
    is_deleted: 0,
    notes: null,
    created_by: 'usr-1',
    created_at: '2026-04-10T00:00:00Z',
    updated_at: '2026-04-10T00:00:00Z',
  };
}

function makeLedgerEntry(
  id: string,
  currencyCode: string,
  direction: 'credit' | 'debit',
  amountDecimal: string,
  rateDecimal: string,
): LedgerEntry {
  return {
    id,
    company_id: 'co-1',
    financial_year_id: 'fy-1',
    pay_cycle_id: 'cyc-1',
    employee_id: 'emp-1',
    entry_kind: direction === 'credit' ? 'allowance' : 'advance',
    deduction_priority: direction === 'debit' ? 3 : null,
    direction,
    amount_minor: parseDecimalToMinor(amountDecimal, 2).toString(10),
    currency_code: currencyCode,
    exchange_rate_e6: parseExchangeRateE6(rateDecimal).toString(10),
    effective_date: '2026-04-10',
    reverses_entry_id: null,
    is_deleted: 0,
    reason: null,
    created_by: 'usr-1',
    created_at: '2026-04-10T00:00:00Z',
    updated_at: '2026-04-10T00:00:00Z',
  };
}

describe('Multi-Currency FX Consolidation Engine', () => {
  it('consolidates mixed INR, USD, EUR, and AED work logs strictly via bigint & locked exchange_rate_e6', () => {
    // Base currency: INR
    // INR: ₹1,000.00 -> ₹1,000.00 (100000n)
    // USD: $100.00 @ 83.50 -> ₹8,350.00 (835000n)
    // EUR: €50.00 @ 90.40 -> ₹4,520.00 (452000n)
    // AED: AED 200.00 @ 22.75 -> ₹4,550.00 (455000n)
    // Total = ₹18,420.00 (1842000n)
    const logs: WorkLog[] = [
      makeWorkLog('w1', 'INR', '1000.00', '1.000000'),
      makeWorkLog('w2', 'USD', '100.00', '83.500000'),
      makeWorkLog('w3', 'EUR', '50.00', '90.400000'),
      makeWorkLog('w4', 'AED', '200.00', '22.750000'),
    ];

    const result = consolidateWorkLogs(logs, 'INR');
    expect(result.baseCurrencyCode).toBe('INR');
    expect(result.totalBaseMinor).toBe(1_842_000n);
    expect(result.byCurrency.map((c) => c.currencyCode)).toEqual(['AED', 'EUR', 'INR', 'USD']);
  });

  it('preserves historical locked exchange rates even when forward FX table changes', () => {
    const entries: LedgerEntry[] = [
      makeLedgerEntry('l1', 'USD', 'credit', '100.00', '83.000000'), // locked @ 83
      makeLedgerEntry('l2', 'USD', 'debit', '20.00', '84.000000'), // locked @ 84
    ];

    const before = consolidateLedgerEntries(entries, 'INR');
    // +8,300 - 1,680 = +6,620.00 (662000n)
    expect(before.totalBaseMinor).toBe(662_000n);

    // Mutate forward rates map (simulates Settings update)
    const updatedForward = {
      ...DEFAULT_FORWARD_FX_RATES_E6,
      USD: '95000000', // 95.00 INR/USD forward-only
    };
    expect(resolveForwardRateE6(updatedForward, 'USD', 'INR')).toBe('95000000');
    expect(resolveForwardRateE6(updatedForward, 'INR', 'INR')).toBe('1000000');

    // Historical consolidated total MUST remain completely immutable!
    const after = consolidateLedgerEntries(entries, 'INR');
    expect(after.totalBaseMinor).toBe(662_000n);
  });
});
