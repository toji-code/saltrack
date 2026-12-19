import { describe, expect, it, vi } from 'vitest';
import { seedSampleWorkspace } from '../core/templates';
import type { EntityTableMap, ISOTimestamp, RecordCounts, TableName, UUID } from '../core/types';
import {
  ALL_TABLES,
  type AppendOnlyRepository,
  type Repository,
  type StorageAdapter,
} from '../storage/adapter';
import { BackupValidationError, exportEncryptedBackup } from './backup';
import { generateRandomDek } from './crypto';
import {
  listDriveBackups,
  pruneOldDriveBackups,
  stageRestoreFromDrive,
  uploadEncryptedBackupToDrive,
} from './driveSync';

function createMockAdapter(): StorageAdapter {
  const store = new Map<TableName, Map<UUID, Record<string, unknown>>>();
  for (const name of ALL_TABLES) store.set(name, new Map());

  const makeRepo = <T extends { id: UUID; is_deleted: 0 | 1; updated_at: ISOTimestamp }>(
    name: TableName,
  ): Repository<T> => {
    const table = store.get(name)!;
    return {
      async getById(id) {
        return (table.get(id) as T | undefined) ?? null;
      },
      async listAll(options) {
        const all = Array.from(table.values()) as T[];
        return options?.includeDeleted ? all : all.filter((r) => r.is_deleted === 0);
      },
      async upsert(record) {
        table.set(record.id, { ...record } as Record<string, unknown>);
        return record;
      },
      async upsertMany(records) {
        for (const r of records) table.set(r.id, { ...r } as Record<string, unknown>);
      },
      async softDelete(id, deletedAt = new Date().toISOString()) {
        const ex = table.get(id) as T | undefined;
        if (ex) table.set(id, { ...ex, is_deleted: 1, updated_at: deletedAt });
      },
    };
  };

  const makeAppendOnly = <T extends { id: UUID }>(name: TableName): AppendOnlyRepository<T> => {
    const table = store.get(name)!;
    return {
      async getById(id) {
        return (table.get(id) as T | undefined) ?? null;
      },
      async listAll() {
        return Array.from(table.values()) as T[];
      },
      async append(record) {
        table.set(record.id, { ...record } as Record<string, unknown>);
        return record;
      },
    };
  };

  return {
    descriptor: {
      platform: 'web',
      label: 'Web Browser',
      engineName: 'In-Memory Test',
      encryptionStatus: 'test',
    },
    async initialize() {},
    async close() {},
    async withTransaction(_t, fn) {
      return fn();
    },
    async getLatestStoredTimestamp() {
      return null;
    },
    async getRecordCounts() {
      const counts: Partial<RecordCounts> = {};
      for (const n of ALL_TABLES) counts[n] = store.get(n)!.size;
      return counts as RecordCounts;
    },
    companies: makeRepo<EntityTableMap['companies']>('companies'),
    financialYears: makeRepo<EntityTableMap['financial_years']>('financial_years'),
    rolesPermissions: makeRepo<EntityTableMap['roles_permissions']>('roles_permissions'),
    users: makeRepo<EntityTableMap['users']>('users'),
    employees: makeRepo<EntityTableMap['employees']>('employees'),
    units: makeRepo<EntityTableMap['units']>('units'),
    rateCards: makeRepo<EntityTableMap['rate_cards']>('rate_cards'),
    payCycles: makeRepo<EntityTableMap['pay_cycles']>('pay_cycles'),
    workLogs: makeRepo<EntityTableMap['work_logs']>('work_logs'),
    ledgerEntries: makeRepo<EntityTableMap['ledger_entries']>('ledger_entries'),
    payoutSplits: makeRepo<EntityTableMap['payout_splits']>('payout_splits'),
    auditLog: makeAppendOnly<EntityTableMap['audit_log']>('audit_log'),
    backupsMeta: makeRepo<EntityTableMap['backups_meta']>('backups_meta'),
    settings: makeRepo<EntityTableMap['settings']>('settings'),
  };
}

describe('Google Drive Encrypted Backup Service (mocked fetch)', () => {
  it('uploads encrypted .saltrack file to appDataFolder', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'drv-123',
          name: 'saltrack-2026-04-10.saltrack',
          createdTime: '2026-04-10T10:00:00Z',
          size: '2048',
        }),
        { status: 200 },
      ),
    );

    const uploaded = await uploadEncryptedBackupToDrive('{"encrypted":true}', 'saltrack-2026-04-10', {
      accessToken: 'tok-abc',
      space: 'appDataFolder',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(uploaded.id).toBe('drv-123');
    expect(uploaded.name).toBe('saltrack-2026-04-10.saltrack');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(String(url)).toContain('/upload/drive/v3/files');
    expect(String((init as RequestInit).body)).toContain('"appDataFolder"');
  });

  it('lists backups and prunes snapshots beyond rolling retention limit', async () => {
    const mockFiles = Array.from({ length: 5 }, (_, i) => ({
      id: `f-${i + 1}`,
      name: `saltrack-${i + 1}.saltrack`,
      createdTime: `2026-04-0${i + 1}T10:00:00Z`,
      size: '1000',
    }));

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      expect(String(input)).toContain('spaces=appDataFolder');
      return new Response(JSON.stringify({ files: mockFiles }), { status: 200 });
    });

    const listed = await listDriveBackups({
      accessToken: 'tok-abc',
      space: 'appDataFolder',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(listed).toHaveLength(5);

    const deleted = await pruneOldDriveBackups({
      accessToken: 'tok-abc',
      space: 'appDataFolder',
      keepCount: 2,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(deleted).toEqual(['f-3', 'f-2', 'f-1']);
  });

  it('stages valid Drive downloads and rejects corrupt payloads without touching live DB', async () => {
    const source = createMockAdapter();
    const live = createMockAdapter();
    const dek = generateRandomDek();
    await seedSampleWorkspace(source, 'manufacturing', '2026-04-10T10:00:00Z');
    const validRaw = await exportEncryptedBackup(source, dek);

    const validFetch = vi.fn().mockResolvedValue(new Response(validRaw, { status: 200 }));
    const staged = await stageRestoreFromDrive({
      fileId: 'f-ok',
      accessToken: 'tok',
      encryptionKey: dek,
      liveAdapter: live,
      fetchImpl: validFetch as unknown as typeof fetch,
    });
    expect(staged.sha256Verified).toBe(true);
    expect(staged.backupCounts.employees).toBe(2);
    expect((await live.getRecordCounts()).employees).toBe(0);

    const corruptFetch = vi.fn().mockResolvedValue(new Response('not-json-garbage', { status: 200 }));
    await expect(
      stageRestoreFromDrive({
        fileId: 'f-bad',
        accessToken: 'tok',
        encryptionKey: dek,
        liveAdapter: live,
        fetchImpl: corruptFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(BackupValidationError);
    expect((await live.getRecordCounts()).employees).toBe(0);
  });
});
