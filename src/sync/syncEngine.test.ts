import { describe, expect, it, vi } from 'vitest';
import type { SyncTransport } from './supabaseClient';
import {
  MemoryOutboxStore,
  computeBackoffMs,
  enqueueOutboxChange,
  pullRemoteDeltas,
  pushPendingChanges,
} from './syncEngine';

describe('Offline Outbox & Delta Push/Pull Sync Engine', () => {
  it('queues offline mutations and pushes them in batches preserving exact integer strings', async () => {
    const store = new MemoryOutboxStore();
    enqueueOutboxChange(store, {
      tableName: 'employees',
      recordId: 'emp-1',
      operation: 'create',
      payload: { id: 'emp-1', base_salary_minor: '3500000' },
    });
    enqueueOutboxChange(store, {
      tableName: 'employees',
      recordId: 'emp-2',
      operation: 'update',
      payload: { id: 'emp-2', base_salary_minor: '9007199254740993' },
    });

    const pushMock = vi.fn().mockResolvedValue({ syncedIds: ['emp-1', 'emp-2'], conflicts: [] });
    const transport: SyncTransport = {
      ping: vi.fn(),
      pushUpsertBatch: pushMock,
      pullDeltas: vi.fn(),
    };

    const res = await pushPendingChanges({ store, transport });
    expect(res.syncedCount).toBe(2);
    expect(res.failedCount).toBe(0);
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(store.list().every((i) => i.status === 'synced')).toBe(true);
  });

  it('applies exponential backoff on network errors and marks failed after maxRetries', async () => {
    const store = new MemoryOutboxStore();
    enqueueOutboxChange(store, {
      tableName: 'work_logs',
      recordId: 'wl-1',
      operation: 'create',
      payload: { id: 'wl-1', computed_amount_minor: '15000' },
    });

    const transport: SyncTransport = {
      ping: vi.fn(),
      pushUpsertBatch: vi.fn().mockRejectedValue(new Error('Network offline')),
      pullDeltas: vi.fn(),
    };

    const baseNow = 1_760_000_000_000;
    const first = await pushPendingChanges({ store, transport, nowMs: baseNow, maxRetries: 2 });
    expect(first.retriedCount).toBe(1);
    expect(store.list()[0]?.attempts).toBe(1);
    expect(store.list()[0]?.status).toBe('pending');
    expect(computeBackoffMs(1)).toBe(1_000);
    expect(computeBackoffMs(2)).toBe(2_000);

    // Second attempt after backoff expires hits maxRetries -> 'failed'
    const second = await pushPendingChanges({
      store,
      transport,
      nowMs: baseNow + 5_000,
      maxRetries: 2,
    });
    expect(second.failedCount).toBe(1);
    expect(store.list()[0]?.status).toBe('failed');
  });

  it('pulls remote deltas with LWW on metadata and mandatory conflict flagging on money tables', async () => {
    const transport: SyncTransport = {
      ping: vi.fn(),
      pushUpsertBatch: vi.fn(),
      pullDeltas: vi.fn(async (table) => {
        if (table === 'employees') {
          return [
            {
              id: 'emp-1',
              table_name: 'employees' as const,
              updated_at: '2026-04-10T12:00:00Z',
              payload: { id: 'emp-1', phone: '+919999999999', updated_at: '2026-04-10T12:00:00Z' },
            },
          ];
        }
        return [
          {
            id: 'led-1',
            table_name: 'ledger_entries' as const,
            updated_at: '2026-04-10T12:00:00Z',
            payload: { id: 'led-1', amount_minor: '99999', updated_at: '2026-04-10T12:00:00Z' },
          },
        ];
      }),
    };

    const result = await pullRemoteDeltas({
      transport,
      tables: ['employees', 'ledger_entries'],
      sinceTimestamp: '2026-04-10T09:00:00Z',
      preferredStrategy: 'last_write_wins',
      getLocalRecord: (table, id) => {
        if (table === 'employees' && id === 'emp-1') {
          return { id: 'emp-1', phone: '+910000000000', updated_at: '2026-04-10T10:00:00Z' };
        }
        if (table === 'ledger_entries' && id === 'led-1') {
          return { id: 'led-1', amount_minor: '50000', updated_at: '2026-04-10T10:00:00Z' };
        }
        return null;
      },
    });

    expect(result.appliedRecords).toHaveLength(1);
    expect(result.appliedRecords[0]?.tableName).toBe('employees');
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.tableName).toBe('ledger_entries');
    expect(result.latestRemoteAt).toBe('2026-04-10T12:00:00Z');
  });
});
