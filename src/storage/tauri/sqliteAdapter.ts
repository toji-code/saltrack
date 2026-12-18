/**
 * Tauri Desktop/Mobile Storage Adapter Stub (SQLite + SQLCipher AES-256)
 *
 * Phase 1.1: Implements the full `StorageAdapter` contract so UI and domain layers remain
 * platform-agnostic. Native Rust SQLCipher commands, DEK OS Keychain wrapping, and atomic
 * migration runners will be wired into `src-tauri/` in Phase 1.2.
 */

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
  type AppendOnlyRepository,
  type PlatformDescriptor,
  type Repository,
  type StorageAdapter,
  StorageAdapterError,
} from '../adapter';

function notImplemented(table: TableName, operation: string): never {
  throw new StorageAdapterError(
    `SQLite/SQLCipher IPC for "${table}.${operation}" will be wired in Phase 1.2.`,
    'SQLITE_ADAPTER_STUB',
  );
}

function createSqliteRepositoryStub<T extends { id: UUID; is_deleted: 0 | 1 }>(
  table: TableName,
): Repository<T> {
  return {
    async getById() {
      notImplemented(table, 'getById');
    },
    async listAll() {
      notImplemented(table, 'listAll');
    },
    async upsert() {
      notImplemented(table, 'upsert');
    },
    async upsertMany() {
      notImplemented(table, 'upsertMany');
    },
    async softDelete() {
      notImplemented(table, 'softDelete');
    },
  };
}

function createSqliteAppendOnlyStub<T extends { id: UUID }>(
  table: TableName,
): AppendOnlyRepository<T> {
  return {
    async getById() {
      notImplemented(table, 'getById');
    },
    async listAll() {
      notImplemented(table, 'listAll');
    },
    async append() {
      notImplemented(table, 'append');
    },
  };
}

export class TauriSqliteStorageAdapter implements StorageAdapter {
  readonly descriptor: PlatformDescriptor = {
    platform: 'tauri',
    label: 'Tauri Desktop',
    engineName: 'SQLite + SQLCipher (AES-256)',
    encryptionStatus: 'OS Keychain DEK + SQLCipher IPC scheduled (Phase 1.2)',
  };

  readonly companies = createSqliteRepositoryStub<Company>('companies');
  readonly financialYears = createSqliteRepositoryStub<FinancialYear>('financial_years');
  readonly rolesPermissions = createSqliteRepositoryStub<RolePermissions>('roles_permissions');
  readonly users = createSqliteRepositoryStub<User>('users');
  readonly employees = createSqliteRepositoryStub<Employee>('employees');
  readonly units = createSqliteRepositoryStub<Unit>('units');
  readonly rateCards = createSqliteRepositoryStub<RateCard>('rate_cards');
  readonly payCycles = createSqliteRepositoryStub<PayCycle>('pay_cycles');
  readonly workLogs = createSqliteRepositoryStub<WorkLog>('work_logs');
  readonly ledgerEntries = createSqliteRepositoryStub<LedgerEntry>('ledger_entries');
  readonly payoutSplits = createSqliteRepositoryStub<PayoutSplit>('payout_splits');
  readonly auditLog = createSqliteAppendOnlyStub<AuditLogEntry>('audit_log');
  readonly backupsMeta = createSqliteRepositoryStub<BackupMeta>('backups_meta');
  readonly settings = createSqliteRepositoryStub<SettingRecord>('settings');

  async initialize(): Promise<void> {
    // Phase 1.2 will invoke Rust command to unwrap DEK via Windows Credential Manager
    // and open the SQLCipher database with pre-migration backup checks.
  }

  async close(): Promise<void> {
    // No-op until native pool is attached.
  }

  async withTransaction<T>(_tables: readonly TableName[], fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  async getLatestStoredTimestamp(): Promise<ISOTimestamp | null> {
    return null;
  }

  async getRecordCounts(): Promise<RecordCounts> {
    return {
      companies: 0,
      financial_years: 0,
      roles_permissions: 0,
      users: 0,
      employees: 0,
      units: 0,
      rate_cards: 0,
      pay_cycles: 0,
      work_logs: 0,
      ledger_entries: 0,
      payout_splits: 0,
      audit_log: 0,
      backups_meta: 0,
      settings: 0,
    };
  }
}
