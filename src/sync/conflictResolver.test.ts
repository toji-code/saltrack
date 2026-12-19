import { describe, expect, it } from 'vitest';
import {
  computeFieldDiffs,
  effectiveConflictStrategy,
  resolveSyncConflict,
} from './conflictResolver';

describe('Deterministic Sync Conflict Resolver', () => {
  it('enforces mandatory flag_for_review on all financial tables even when LWW is requested', () => {
    for (const table of ['ledger_entries', 'work_logs', 'rate_cards', 'financial_years'] as const) {
      expect(effectiveConflictStrategy(table, 'last_write_wins')).toBe('flag_for_review');
    }
    expect(effectiveConflictStrategy('employees', 'last_write_wins')).toBe('last_write_wins');
  });

  it('applies Last-Write-Wins on non-financial metadata tables', () => {
    const res = resolveSyncConflict({
      tableName: 'employees',
      recordId: 'emp-1',
      localPayload: { id: 'emp-1', phone: '+911111111111', updated_at: '2026-04-10T10:00:00Z' },
      remotePayload: { id: 'emp-1', phone: '+912222222222', updated_at: '2026-04-10T11:00:00Z' },
      clientUpdatedAt: '2026-04-10T10:00:00Z',
      remoteUpdatedAt: '2026-04-10T11:00:00Z',
      preferredStrategy: 'last_write_wins',
    });
    expect(res.outcome).toBe('accept_remote');
    if (res.outcome === 'accept_remote') {
      expect(res.payload.phone).toBe('+912222222222');
    }
  });

  it('flags concurrent money edits on ledger_entries for manual review with field diffs', () => {
    const diffs = computeFieldDiffs(
      { id: 'led-1', amount_minor: '100000', updated_at: '2026-04-10T10:00:00Z' },
      { id: 'led-1', amount_minor: '125000', updated_at: '2026-04-10T11:00:00Z' },
    );
    expect(diffs).toEqual([
      { field: 'amount_minor', localValue: '100000', remoteValue: '125000' },
    ]);

    const res = resolveSyncConflict({
      tableName: 'ledger_entries',
      recordId: 'led-1',
      localPayload: { id: 'led-1', amount_minor: '100000', updated_at: '2026-04-10T10:00:00Z' },
      remotePayload: { id: 'led-1', amount_minor: '125000', updated_at: '2026-04-10T11:00:00Z' },
      clientUpdatedAt: '2026-04-10T10:00:00Z',
      remoteUpdatedAt: '2026-04-10T11:00:00Z',
      preferredStrategy: 'last_write_wins',
    });
    expect(res.outcome).toBe('flag_for_review');
    if (res.outcome === 'flag_for_review') {
      expect(res.conflict.diffs[0]?.field).toBe('amount_minor');
    }
  });
});
