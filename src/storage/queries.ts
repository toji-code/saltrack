import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuditLogEntry,
  BackupMeta,
  Company,
  Employee,
  FinancialYear,
  LedgerEntry,
  PayCycle,
  PayoutSplit,
  RateCard,
  RolePermissions,
  SettingRecord,
  Unit,
  User,
  WorkLog,
} from '../core/types';
import { getStorageAdapter, type StorageAdapter } from './index';

export const WORKSPACE_QUERY_KEY = ['saltrack-workspace'] as const;

export interface WorkspaceSnapshot {
  companies: Company[];
  financialYears: FinancialYear[];
  rolesPermissions: RolePermissions[];
  users: User[];
  employees: Employee[];
  units: Unit[];
  rateCards: RateCard[];
  payCycles: PayCycle[];
  workLogs: WorkLog[];
  ledgerEntries: LedgerEntry[];
  payoutSplits: PayoutSplit[];
  auditLog: AuditLogEntry[];
  backupsMeta: BackupMeta[];
  settings: SettingRecord[];
  latestTimestamp: string | null;
}

export function makeEntityId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

export async function loadWorkspaceSnapshot(
  adapter: StorageAdapter = getStorageAdapter(),
): Promise<WorkspaceSnapshot> {
  await adapter.initialize();

  const [
    companies,
    financialYears,
    rolesPermissions,
    users,
    employees,
    units,
    rateCards,
    payCycles,
    workLogs,
    ledgerEntries,
    payoutSplits,
    auditLog,
    backupsMeta,
    settings,
    latestTimestamp,
  ] = await Promise.all([
    adapter.companies.listAll(),
    adapter.financialYears.listAll(),
    adapter.rolesPermissions.listAll(),
    adapter.users.listAll(),
    adapter.employees.listAll(),
    adapter.units.listAll(),
    adapter.rateCards.listAll(),
    adapter.payCycles.listAll(),
    adapter.workLogs.listAll(),
    adapter.ledgerEntries.listAll(),
    adapter.payoutSplits.listAll(),
    adapter.auditLog.listAll(),
    adapter.backupsMeta.listAll(),
    adapter.settings.listAll(),
    adapter.getLatestStoredTimestamp(),
  ]);

  return {
    companies,
    financialYears: [...financialYears].sort((a, b) => b.start_date.localeCompare(a.start_date)),
    rolesPermissions,
    users,
    employees: [...employees].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    units: [...units].sort((a, b) => a.code.localeCompare(b.code)),
    rateCards: [...rateCards].sort((a, b) => b.effective_from.localeCompare(a.effective_from)),
    payCycles: [...payCycles].sort((a, b) => b.start_date.localeCompare(a.start_date)),
    workLogs: [...workLogs].sort((a, b) => b.work_date.localeCompare(a.work_date)),
    ledgerEntries: [...ledgerEntries].sort((a, b) => b.effective_date.localeCompare(a.effective_date)),
    payoutSplits,
    auditLog: [...auditLog].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    backupsMeta: [...backupsMeta].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    settings,
    latestTimestamp,
  };
}

export function useWorkspaceData() {
  const adapter = getStorageAdapter();
  return useQuery({
    queryKey: WORKSPACE_QUERY_KEY,
    queryFn: () => loadWorkspaceSnapshot(adapter),
  });
}

export function useInvalidateWorkspace() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: WORKSPACE_QUERY_KEY });
}
