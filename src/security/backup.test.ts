import { describe, expect, it } from 'vitest';
import { seedSampleWorkspace } from '../core/templates';
import type { EntityTableMap, ISOTimestamp, RecordCounts, TableName, UUID } from '../core/types';
import {
  ALL_TABLES,
  type AppendOnlyRepository,
  type Repository,
  type StorageAdapter,
} from '../storage/adapter';
import {
  BackupValidationError,
  applyStagedBackup,
  exportEncryptedBackup,
  stageAndValidateBackup,
  type SalTrackBackupEnvelope,
} from './backup';
import { generateRandomDek } from './crypto';

/** Minimal in-memory StorageAdapter for fast deterministic Node tests. */
function createInMemoryAdapter(): StorageAdapter {
  const store = new Map<TableName, Map<UUID, Record<string, unknown>>>();
  for (const name of ALL_TABLES) {
    store.set(name, new Map());
  }

  function makeRepo<T extends { id: UUID; is_deleted: 0 | 1; updated_at: ISOTimestamp }>(
    name: TableName,
  ): Repository<T> {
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
        for (const r of records) {
          table.set(r.id, { ...r } as Record<string, unknown>);
        }
      },
      async softDelete(id, deletedAt = new Date().toISOString()) {
        const existing = table.get(id) as T | undefined;
        if (existing) {
          table.set(id, { ...existing, is_deleted: 1, updated_at: deletedAt });
        }
      },
    };
  }

  function makeAppendOnlyRepo<T extends { id: UUID }>(name: TableName): AppendOnlyRepository<T> {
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
  }

  return {
    descriptor: {
      platform: 'web',
      label: 'Web Browser',
      engineName: 'In-Memory Test Adapter',
      encryptionStatus: 'test',
    },
    async initialize() {},
    async close() {},
    async withTransaction(_tables, fn) {
      return fn();
    },
    async getLatestStoredTimestamp() {
      const timestamps: string[] = [];
      for (const r of store.get('audit_log')!.values()) {
        timestamps.push(String(r.timestamp));
      }
      for (const r of store.get('work_logs')!.values()) {
        timestamps.push(String(r.created_at));
      }
      return timestamps.length > 0 ? (timestamps.sort().at(-1) ?? null) : null;
    },
    async getRecordCounts() {
      const counts: Partial<RecordCounts> = {};
      for (const name of ALL_TABLES) {
        counts[name] = store.get(name)!.size;
      }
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
    auditLog: makeAppendOnlyRepo<EntityTableMap['audit_log']>('audit_log'),
    backupsMeta: makeRepo<EntityTableMap['backups_meta']>('backups_meta'),
    settings: makeRepo<EntityTableMap['settings']>('settings'),
  };
}

describe('Encrypted .saltrack Backup & Safe Restore Staging', () => {
  it('exports all 14 tables, stages & verifies checksum, and returns comparison diff without mutating live DB', async () => {
    const sourceAdapter = createInMemoryAdapter();
    const targetAdapter = createInMemoryAdapter();
    const dek = generateRandomDek();

    await seedSampleWorkspace(sourceAdapter, 'manufacturing', '2026-04-10T12:00:00Z');
    const rawBackup = await exportEncryptedBackup(sourceAdapter, dek, {
      createdAt: '2026-04-10T12:05:00Z',
    });

    const envelope = JSON.parse(rawBackup) as SalTrackBackupEnvelope;
    expect(envelope.format).toBe('saltrack-backup');
    expect(envelope.schemaVersion).toBe(1);
    expect(envelope.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(envelope.recordCounts.employees).toBe(2);

    // Stage against empty live adapter
    const staged = await stageAndValidateBackup(rawBackup, dek, targetAdapter);
    expect(staged.sha256Verified).toBe(true);
    expect(staged.localCounts.employees).toBe(0);
    expect(staged.backupCounts.employees).toBe(2);
    expect(staged.localLatestAt).toBeNull();
    expect(staged.backupLatestAt).toBe('2026-04-10T12:00:00Z');

    // Live DB must STILL be untouched until applyStagedBackup is explicitly called
    expect((await targetAdapter.getRecordCounts()).employees).toBe(0);

    // After user confirmation, apply atomically
    await applyStagedBackup(targetAdapter, staged);
    expect((await targetAdapter.getRecordCounts()).employees).toBe(2);
    expect((await targetAdapter.getRecordCounts()).work_logs).toBe(1);
  });

  it('rejects tampered SHA-256 checksum without touching live storage', async () => {
    const source = createInMemoryAdapter();
    const live = createInMemoryAdapter();
    const dek = generateRandomDek();

    await seedSampleWorkspace(source, 'construction', '2026-04-10T12:00:00Z');
    const raw = await exportEncryptedBackup(source, dek);
    const tampered = JSON.parse(raw) as SalTrackBackupEnvelope;
    tampered.sha256 = tampered.sha256.startsWith('0')
      ? `1${tampered.sha256.slice(1)}`
      : `0${tampered.sha256.slice(1)}`;

    await expect(
      stageAndValidateBackup(JSON.stringify(tampered), dek, live),
    ).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
    expect((await live.getRecordCounts()).companies).toBe(0);
  });

  it('rejects wrong decryption key and unsupported newer schema version', async () => {
    const source = createInMemoryAdapter();
    const live = createInMemoryAdapter();
    const dek = generateRandomDek();
    const wrongDek = generateRandomDek();

    await seedSampleWorkspace(source, 'freelance', '2026-04-10T12:00:00Z');
    const raw = await exportEncryptedBackup(source, dek);

    await expect(stageAndValidateBackup(raw, wrongDek, live)).rejects.toThrow(BackupValidationError);

    const futureEnvelope = JSON.parse(raw) as SalTrackBackupEnvelope;
    futureEnvelope.schemaVersion = 99;
    await expect(
      stageAndValidateBackup(JSON.stringify(futureEnvelope), dek, live, 1),
    ).rejects.toMatchObject({ code: 'SCHEMA_VERSION_UNSUPPORTED' });
    expect((await live.getRecordCounts()).employees).toBe(0);
  });
});
