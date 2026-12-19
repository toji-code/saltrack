import { useMemo, useState } from 'react';
import { ArrowRight, Download, History, ShieldAlert } from 'lucide-react';
import { TablePagination } from '../components/TablePagination';
import { formatDate } from '../core/money';
import type { AuditAction, Company } from '../core/types';
import type { WorkspaceSnapshot } from '../storage/queries';
import { downloadTextFile, toCsv } from '../utils/export';

interface AuditLogViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
}

const ENTITY_FILTER_OPTIONS = [
  { value: 'all', label: 'All Entities' },
  { value: 'employees', label: 'Employee' },
  { value: 'rate_cards', label: 'Rate Card' },
  { value: 'work_logs', label: 'Work Log' },
  { value: 'ledger_entries', label: 'Ledger Entry' },
  { value: 'financial_years', label: 'Financial Year' },
] as const;

const ACTION_FILTER_OPTIONS: readonly { value: 'all' | AuditAction; label: string }[] = [
  { value: 'all', label: 'All Actions' },
  { value: 'create', label: 'Create' },
  { value: 'update', label: 'Update' },
  { value: 'soft_delete', label: 'Soft Delete' },
  { value: 'reverse', label: 'Reversal' },
  { value: 'past_fy_edit', label: 'Past-FY / Rollover' },
  { value: 'restore', label: 'Restore' },
  { value: 'role_change', label: 'Role Change' },
  { value: 'lock_config', label: 'Lock Config' },
];

const PAGE_SIZE = 100;

export function AuditLogView({ workspace, company }: AuditLogViewProps) {
  const [actorFilter, setActorFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');
  const [pastFyOnly, setPastFyOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const userMap = useMemo(
    () => new Map(workspace.users.map((u) => [u.id, u.display_name])),
    [workspace.users],
  );

  const filteredEntries = useMemo(() => {
    return workspace.auditLog.filter((entry) => {
      if (actorFilter !== 'all' && entry.user_id !== actorFilter) return false;
      if (entityFilter !== 'all' && entry.entity_type !== entityFilter) return false;
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (pastFyOnly && entry.is_past_fy_edit !== 1) return false;
      const isoDay = entry.timestamp.slice(0, 10);
      if (dateFrom && isoDay < dateFrom) return false;
      if (dateTo && isoDay > dateTo) return false;
      return true;
    });
  }, [workspace.auditLog, actorFilter, entityFilter, actionFilter, pastFyOnly, dateFrom, dateTo]);

  const paginatedEntries = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, page]);

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Actor',
      'Action',
      'Entity Type',
      'Entity ID',
      'Field',
      'Old Value',
      'New Value',
      'Past FY Edit',
      'Reason',
    ];
    const rows = filteredEntries.map((entry) => [
      entry.timestamp,
      userMap.get(entry.user_id) ?? entry.user_id,
      entry.action,
      entry.entity_type,
      entry.entity_id,
      entry.field_name ?? '',
      entry.old_value ?? '',
      entry.new_value ?? '',
      entry.is_past_fy_edit === 1 ? 'YES' : 'NO',
      entry.reason ?? '',
    ]);
    downloadTextFile(
      `saltrack-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(headers, rows),
      'text/csv;charset=utf-8',
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <section
        className="rounded-xl border p-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <History className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              Immutable Audit Log &amp; Reversal Trail
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Append-only history of edits, rate updates, linked reversals, and past-FY rollovers ({filteredEntries.length} matching entries).
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export Audit CSV
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by actor"
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="all">All Users / Actors</option>
            {workspace.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.display_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by entity type"
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {ENTITY_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value as 'all' | AuditAction);
              setPage(1);
            }}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {ACTION_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Audit start date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            aria-label="Audit end date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />

          <label className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: 'var(--border-color)' }}>
            <input
              type="checkbox"
              checked={pastFyOnly}
              onChange={(e) => {
                setPastFyOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span>Past-FY Only</span>
          </label>
        </div>
      </section>

      {/* Audit Table */}
      <section
        className="rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                <th className="px-4 py-2.5 font-semibold">Actor</th>
                <th className="px-4 py-2.5 font-semibold">Entity / Action</th>
                <th className="px-4 py-2.5 font-semibold">Diff (Old → New)</th>
                <th className="px-4 py-2.5 font-semibold">Reason</th>
              </tr>
            </thead>
            <tbody>
              {paginatedEntries.map((entry) => (
                <tr key={entry.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                    <div>{formatDate(entry.timestamp, company.date_format)}</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {entry.timestamp.slice(11, 19)} UTC
                    </div>
                  </td>
                  <td className="px-4 py-2.5 font-medium">
                    {userMap.get(entry.user_id) ?? entry.user_id}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
                      >
                        {entry.action}
                      </span>
                      {entry.is_past_fy_edit === 1 && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-text)' }}
                        >
                          <ShieldAlert className="h-3 w-3" /> Past FY
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {entry.entity_type} · {entry.entity_id.slice(0, 12)}
                      {entry.field_name ? ` · ${entry.field_name}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span
                        className="rounded border px-1.5 py-0.5"
                        style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
                      >
                        {entry.old_value ?? '∅'}
                      </span>
                      <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                      <span
                        className="rounded border px-1.5 py-0.5 font-semibold"
                        style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
                      >
                        {entry.new_value ?? '∅'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                    {entry.reason ?? '—'}
                  </td>
                </tr>
              ))}
              {paginatedEntries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No audit log entries match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          totalItems={filteredEntries.length}
          pageSize={PAGE_SIZE}
          currentPage={page}
          onPageChange={setPage}
        />
      </section>
    </div>
  );
}
