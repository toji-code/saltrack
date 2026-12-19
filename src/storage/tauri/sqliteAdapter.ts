/**
 * Tauri Desktop / Mobile Storage Adapter (SQLite + SQLCipher AES-256 via Rust IPC)
 *
 * Calls the exact Rust commands defined in `src-tauri/src/db.rs` and `src-tauri/src/keychain.rs`:
 *  - `keychain_get_dek`, `keychain_set_dek`, `keychain_delete_dek` (explicit `KEYRING_UNAVAILABLE` fallback on Linux)
 *  - `db_init`, `db_query`, `db_execute`, `db_transaction`, `db_export_snapshot`
 */

import { invoke } from '@tauri-apps/api/core';
import type {
  AuditLogEntry,
  BackupMeta,
  Company,
  Employee,
  FinancialYear,
  ISOTimestamp,
  LedgerEntry,
  PayCycle,
  PayoutSplit,
  RateCard,
  RecordCounts,
  RolePermissions,
  SettingRecord,
  TableName,
  UUID,
  Unit,
  User,
  WorkLog,
} from '../../core/types';
import {
  ALL_TABLES,
  type AppendOnlyRepository,
  type PlatformDescriptor,
  type Repository,
  type StorageAdapter,
  StorageAdapterError,
} from '../adapter';

export const TAURI_KEYCHAIN_SERVICE = 'com.saltrix.saltrack';
export const TAURI_DEFAULT_DB_PATH = 'saltrack.db';

interface RustCommandError {
  code?: string;
  message?: string;
}

function wrapIpcError(err: unknown, fallbackCode: string): StorageAdapterError {
  if (typeof err === 'object' && err !== null) {
    const e = err as RustCommandError;
    if (e.message) {
      return new StorageAdapterError(e.message, e.code ?? fallbackCode);
    }
  }
  return new StorageAdapterError(
    err instanceof Error ? err.message : String(err),
    fallbackCode,
  );
}

async function invokeDb<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw wrapIpcError(err, 'TAURI_IPC_ERROR');
  }
}

/** Reads the wrapped DEK from OS Keychain. Surfaces `KEYRING_UNAVAILABLE` cleanly on Linux fallback. */
export async function tauriKeychainGetDek(account = 'default'): Promise<string | null> {
  return invokeDb<string | null>('keychain_get_dek', {
    service: TAURI_KEYCHAIN_SERVICE,
    account,
  });
}

export async function tauriKeychainSetDek(
  wrappedDekJson: string,
  account = 'default',
): Promise<void> {
  await invokeDb<void>('keychain_set_dek', {
    service: TAURI_KEYCHAIN_SERVICE,
    account,
    wrappedDekJson,
  });
}

export async function tauriKeychainDeleteDek(account = 'default'): Promise<void> {
  await invokeDb<void>('keychain_delete_dek', {
    service: TAURI_KEYCHAIN_SERVICE,
    account,
  });
}

function createSqliteRepository<T extends { id: UUID; is_deleted: 0 | 1 }>(
  table: TableName,
): Repository<T> {
  return {
    async getById(id) {
      const rows = await invokeDb<T[]>('db_query', {
        req: {
          table,
          sql: `SELECT * FROM ${table} WHERE id = ?1 LIMIT 1`,
          params: [id],
        },
      });
      return rows[0] ?? null;
    },
    async listAll(options) {
      const sql = options?.includeDeleted
        ? `SELECT * FROM ${table}`
        : `SELECT * FROM ${table} WHERE is_deleted = 0`;
      return invokeDb<T[]>('db_query', {
        req: { table, sql, params: [] },
      });
    },
    async upsert(record) {
      await invokeDb<number>('db_execute', {
        req: {
          table,
          sql: `INSERT OR REPLACE INTO ${table} (id, payload_json) VALUES (?1, ?2)`,
          params: [record.id, JSON.stringify(record)],
        },
      });
      return record;
    },
    async upsertMany(records) {
      await invokeDb<number>('db_transaction', {
        req: {
          statements: records.map((record) => ({
            table,
            sql: `INSERT OR REPLACE INTO ${table} (id, payload_json) VALUES (?1, ?2)`,
            params: [record.id, JSON.stringify(record)],
          })),
        },
      });
    },
    async softDelete(id, deletedAt = new Date().toISOString()) {
      await invokeDb<number>('db_execute', {
        req: {
          table,
          sql: `UPDATE ${table} SET is_deleted = 1, updated_at = ?2 WHERE id = ?1`,
          params: [id, deletedAt],
        },
      });
    },
  };
}

function createSqliteAppendOnlyRepository<T extends { id: UUID }>(
  table: TableName,
): AppendOnlyRepository<T> {
  return {
    async getById(id) {
      const rows = await invokeDb<T[]>('db_query', {
        req: {
          table,
          sql: `SELECT * FROM ${table} WHERE id = ?1 LIMIT 1`,
          params: [id],
        },
      });
      return rows[0] ?? null;
    },
    async listAll() {
      return invokeDb<T[]>('db_query', {
        req: { table, sql: `SELECT * FROM ${table}`, params: [] },
      });
    },
    async append(record) {
      await invokeDb<number>('db_execute', {
        req: {
          table,
          sql: `INSERT INTO ${table} (id, payload_json) VALUES (?1, ?2)`,
          params: [record.id, JSON.stringify(record)],
        },
      });
      return record;
    },
  };
}

export class TauriSqliteStorageAdapter implements StorageAdapter {
  readonly descriptor: PlatformDescriptor = {
    platform: 'tauri',
    label: 'Tauri Desktop',
    engineName: 'SQLite + SQLCipher (AES-256)',
    encryptionStatus: 'OS Keychain DEK + SQLCipher IPC commands scaffolded',
  };

  readonly companies = createSqliteRepository<Company>('companies');
  readonly financialYears = createSqliteRepository<FinancialYear>('financial_years');
  readonly rolesPermissions = createSqliteRepository<RolePermissions>('roles_permissions');
  readonly users = createSqliteRepository<User>('users');
  readonly employees = createSqliteRepository<Employee>('employees');
  readonly units = createSqliteRepository<Unit>('units');
  readonly rateCards = createSqliteRepository<RateCard>('rate_cards');
  readonly payCycles = createSqliteRepository<PayCycle>('pay_cycles');
  readonly workLogs = createSqliteRepository<WorkLog>('work_logs');
  readonly ledgerEntries = createSqliteRepository<LedgerEntry>('ledger_entries');
  readonly payoutSplits = createSqliteRepository<PayoutSplit>('payout_splits');
  readonly auditLog = createSqliteAppendOnlyRepository<AuditLogEntry>('audit_log');
  readonly backupsMeta = createSqliteRepository<BackupMeta>('backups_meta');
  readonly settings = createSqliteRepository<SettingRecord>('settings');

  constructor(private readonly dbPath: string = TAURI_DEFAULT_DB_PATH) {}

  async initialize(hexDek?: string): Promise<void> {
    if (!hexDek) {
      return;
    }
    await invokeDb('db_init', {
      req: {
        dbPath: this.dbPath,
        hexDek,
        createPreMigrationBackup: true,
      },
    });
  }

  async close(): Promise<void> {
    // Native connection pool closes cleanly on app shutdown.
  }

  async withTransaction<T>(_tables: readonly TableName[], fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  async exportSnapshot(): Promise<unknown> {
    return invokeDb('db_export_snapshot', { dbPath: this.dbPath });
  }

  async getLatestStoredTimestamp(): Promise<ISOTimestamp | null> {
    try {
      const [auditRows, logRows] = await Promise.all([
        invokeDb<{ ts?: string }[]>('db_query', {
          req: { table: 'audit_log', sql: 'SELECT MAX(timestamp) AS ts FROM audit_log', params: [] },
        }),
        invokeDb<{ ts?: string }[]>('db_query', {
          req: { table: 'work_logs', sql: 'SELECT MAX(created_at) AS ts FROM work_logs', params: [] },
        }),
      ]);
      const candidates = [auditRows[0]?.ts, logRows[0]?.ts].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      );
      return candidates.length > 0 ? (candidates.sort().at(-1) ?? null) : null;
    } catch {
      return null;
    }
  }

  async getRecordCounts(): Promise<RecordCounts> {
    const entries = await Promise.all(
      ALL_TABLES.map(async (tableName) => {
        try {
          const rows = await invokeDb<{ cnt?: number }[]>('db_query', {
            req: { table: tableName, sql: `SELECT COUNT(*) AS cnt FROM ${tableName}`, params: [] },
          });
          return [tableName, rows[0]?.cnt ?? 0] as const;
        } catch {
          return [tableName, 0] as const;
        }
      }),
    );
    return Object.fromEntries(entries) as unknown as RecordCounts;
  }
}
