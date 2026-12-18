/**
 * Web / PWA Storage Adapter (IndexedDB via Dexie.js)
 *
 * Phase 1.1: Full 14-table schema, soft-delete enforcement, and atomic `db.transaction('rw', ...)`.
 * Phase 2 will wrap sensitive fields / payloads with Web Crypto API (AES-GCM) using the random DEK.
 */

import Dexie, { type Table } from 'dexie';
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
} from '../adapter';

class SalTrackDexieDatabase extends Dexie {
  companies!: Table<Company, UUID>;
  financial_years!: Table<FinancialYear, UUID>;
  roles_permissions!: Table<RolePermissions, UUID>;
  users!: Table<User, UUID>;
  employees!: Table<Employee, UUID>;
  units!: Table<Unit, UUID>;
  rate_cards!: Table<RateCard, UUID>;
  pay_cycles!: Table<PayCycle, UUID>;
  work_logs!: Table<WorkLog, UUID>;
  ledger_entries!: Table<LedgerEntry, UUID>;
  payout_splits!: Table<PayoutSplit, UUID>;
  audit_log!: Table<AuditLogEntry, UUID>;
  backups_meta!: Table<BackupMeta, UUID>;
  settings!: Table<SettingRecord, UUID>;

  constructor(dbName = 'saltrack_local_v1') {
    super(dbName);
    this.version(1).stores({
      companies: 'id, name, is_deleted',
      financial_years: 'id, company_id, is_current, start_date, end_date, is_deleted',
      roles_permissions: 'id, company_id, name, is_deleted',
      users: 'id, company_id, role_id, is_active, is_deleted',
      employees: 'id, company_id, role_id, employee_code, status, is_deleted',
      units: 'id, company_id, code, is_active, is_deleted',
      rate_cards:
        'id, company_id, unit_id, scope_level, employee_id, role_id, effective_from, is_deleted',
      pay_cycles:
        'id, company_id, financial_year_id, status, start_date, end_date, is_deleted',
      work_logs:
        'id, company_id, financial_year_id, pay_cycle_id, employee_id, unit_id, work_date, is_deleted, created_at',
      ledger_entries:
        'id, company_id, financial_year_id, pay_cycle_id, employee_id, entry_kind, effective_date, reverses_entry_id, is_deleted',
      payout_splits: 'id, ledger_entry_id, method, paid_at, is_deleted',
      audit_log: 'id, company_id, user_id, timestamp, entity_type, entity_id, is_past_fy_edit',
      backups_meta: 'id, company_id, destination, created_at, is_deleted',
      settings: 'id, company_id, key, is_deleted',
    });
  }
}

function createDexieRepository<
  T extends { id: UUID; is_deleted: 0 | 1; updated_at: ISOTimestamp },
>(table: Table<T, UUID>): Repository<T> {
  return {
    async getById(id) {
      return (await table.get(id)) ?? null;
    },
    async listAll(options) {
      if (options?.includeDeleted) {
        return table.toArray();
      }
      return table.filter((row) => row.is_deleted === 0).toArray();
    },
    async upsert(record) {
      await table.put(record);
      return record;
    },
    async upsertMany(records) {
      await table.bulkPut(records as T[]);
    },
    async softDelete(id, deletedAt = new Date().toISOString()) {
      const existing = await table.get(id);
      if (!existing) return;
      await table.put({
        ...existing,
        is_deleted: 1,
        updated_at: deletedAt,
      });
    },
  };
}

function createAppendOnlyDexieRepository<T extends { id: UUID }>(
  table: Table<T, UUID>,
): AppendOnlyRepository<T> {
  return {
    async getById(id) {
      return (await table.get(id)) ?? null;
    },
    async listAll() {
      return table.toArray();
    },
    async append(record) {
      await table.add(record);
      return record;
    },
  };
}

export class DexieStorageAdapter implements StorageAdapter {
  readonly descriptor: PlatformDescriptor = {
    platform: 'web',
    label: 'Web Browser',
    engineName: 'IndexedDB (Dexie.js)',
    encryptionStatus: 'Web Crypto AES-GCM layer scheduled (Phase 2)',
  };

  private readonly db: SalTrackDexieDatabase;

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

  constructor(dbName = 'saltrack_local_v1') {
    this.db = new SalTrackDexieDatabase(dbName);
    this.companies = createDexieRepository(this.db.companies);
    this.financialYears = createDexieRepository(this.db.financial_years);
    this.rolesPermissions = createDexieRepository(this.db.roles_permissions);
    this.users = createDexieRepository(this.db.users);
    this.employees = createDexieRepository(this.db.employees);
    this.units = createDexieRepository(this.db.units);
    this.rateCards = createDexieRepository(this.db.rate_cards);
    this.payCycles = createDexieRepository(this.db.pay_cycles);
    this.workLogs = createDexieRepository(this.db.work_logs);
    this.ledgerEntries = createDexieRepository(this.db.ledger_entries);
    this.payoutSplits = createDexieRepository(this.db.payout_splits);
    this.auditLog = createAppendOnlyDexieRepository(this.db.audit_log);
    this.backupsMeta = createDexieRepository(this.db.backups_meta);
    this.settings = createDexieRepository(this.db.settings);
  }

  async initialize(): Promise<void> {
    if (!this.db.isOpen()) {
      await this.db.open();
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async withTransaction<T>(tables: readonly TableName[], fn: () => Promise<T>): Promise<T> {
    const dexieTables = tables.map((name) => this.db.table(name));
    return this.db.transaction('rw', dexieTables, fn);
  }

  async getLatestStoredTimestamp(): Promise<ISOTimestamp | null> {
    const [latestAudit, latestWorkLog] = await Promise.all([
      this.db.audit_log.orderBy('timestamp').last(),
      this.db.work_logs.orderBy('created_at').last(),
    ]);
    const candidates = [latestAudit?.timestamp, latestWorkLog?.created_at].filter(
      (v): v is string => typeof v === 'string',
    );
    if (candidates.length === 0) return null;
    return candidates.sort().at(-1) ?? null;
  }

  async getRecordCounts(): Promise<RecordCounts> {
    const entries = await Promise.all(
      ALL_TABLES.map(async (tableName) => [tableName, await this.db.table(tableName).count()] as const),
    );
    return Object.fromEntries(entries) as unknown as RecordCounts;
  }
}
