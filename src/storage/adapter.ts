/**
 * SalTrack Unified Storage Adapter Contract
 *
 * RULE (docs/ARCHITECTURE.md & docs/ANTIGRAVITY_WORKFLOW.md):
 * Domain code and React components MUST NEVER call SQLite, IndexedDB, or Tauri IPC directly.
 * All persistence flows through `StorageAdapter` with parity between:
 *  - Web / PWA: IndexedDB (Dexie.js) + Web Crypto AES-GCM (`src/storage/web/dexieAdapter.ts`)
 *  - Desktop / Mobile: SQLite + SQLCipher AES-256 (`src/storage/tauri/sqliteAdapter.ts`)
 */

import type {
  AuditLogEntry,
  BackupMeta,
  Company,
  Employee,
  EntityTableMap,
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
} from '../core/types';

export type StoragePlatform = 'tauri' | 'web';

export interface PlatformDescriptor {
  platform: StoragePlatform;
  label: 'Tauri Desktop' | 'Web Browser';
  engineName: string;
  encryptionStatus: string;
}

export interface Repository<T extends { id: UUID; is_deleted: 0 | 1 }> {
  getById(id: UUID): Promise<T | null>;
  listAll(options?: { includeDeleted?: boolean }): Promise<T[]>;
  upsert(record: T): Promise<T>;
  upsertMany(records: readonly T[]): Promise<void>;
  /** Soft-delete only — never hard-delete financial history or employees with history. */
  softDelete(id: UUID, deletedAt?: ISOTimestamp): Promise<void>;
}

export interface AppendOnlyRepository<T extends { id: UUID }> {
  getById(id: UUID): Promise<T | null>;
  listAll(): Promise<T[]>;
  append(record: T): Promise<T>;
}

export interface StorageAdapter {
  readonly descriptor: PlatformDescriptor;

  initialize(): Promise<void>;
  close(): Promise<void>;

  /** Executes an atomic read/write transaction across tables; rolls back on error. */
  withTransaction<T>(tables: readonly TableName[], fn: () => Promise<T>): Promise<T>;

  /** Returns the latest stored timestamp across `audit_log` and `work_logs` for Clock Skew Guard. */
  getLatestStoredTimestamp(): Promise<ISOTimestamp | null>;

  /** Returns exact record counts across all 14 tables for restore comparison dialogs. */
  getRecordCounts(): Promise<RecordCounts>;

  // All 14 canonical repositories matching docs/DATABASE_SCHEMA.md
  readonly companies: Repository<Company>;
  readonly financialYears: Repository<FinancialYear>;
  readonly rolesPermissions: Repository<RolePermissions>;
  readonly users: Repository<User>;
  readonly employees: Repository<Employee>;
  readonly units: Repository<Unit>;
  readonly rateCards: Repository<RateCard>;
  readonly payCycles: Repository<PayCycle>;
  readonly workLogs: Repository<WorkLog>;
  readonly ledgerEntries: Repository<LedgerEntry>;
  readonly payoutSplits: Repository<PayoutSplit>;
  readonly auditLog: AppendOnlyRepository<AuditLogEntry>;
  readonly backupsMeta: Repository<BackupMeta>;
  readonly settings: Repository<SettingRecord>;
}

export const ALL_TABLES: readonly (keyof EntityTableMap)[] = [
  'companies',
  'financial_years',
  'roles_permissions',
  'users',
  'employees',
  'units',
  'rate_cards',
  'pay_cycles',
  'work_logs',
  'ledger_entries',
  'payout_splits',
  'audit_log',
  'backups_meta',
  'settings',
] as const;

export class StorageAdapterError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'StorageAdapterError';
  }
}
