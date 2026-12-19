import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Upload, X } from 'lucide-react';
import type { Company, FinancialYear, PayCycle } from '../core/types';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import {
  commitEmployeesImport,
  commitWorkLogsImport,
  parseEmployeesCsvDryRun,
  parseWorkLogsCsvDryRun,
  type DryRunImportResult,
  type ParsedEmployeeImportRow,
  type ParsedWorkLogImportRow,
} from '../utils/csvImport';

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  actorUserId: string;
  onImported: () => Promise<void>;
}

export function CsvImportModal({
  open,
  onClose,
  workspace,
  company,
  activeFy,
  actorUserId,
  onImported,
}: CsvImportModalProps) {
  const [importKind, setImportKind] = useState<'employees' | 'work_logs'>('employees');
  const [csvText, setCsvText] = useState('');
  const [empPreview, setEmpPreview] = useState<DryRunImportResult<ParsedEmployeeImportRow> | null>(null);
  const [wlPreview, setWlPreview] = useState<DryRunImportResult<ParsedWorkLogImportRow> | null>(null);
  const [committing, setCommitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  const resetPreview = () => {
    setEmpPreview(null);
    setWlPreview(null);
    setStatusMessage(null);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    resetPreview();
    e.target.value = '';
  };

  const handleDryRun = () => {
    resetPreview();
    if (!csvText.trim()) {
      setStatusMessage('Paste CSV content or choose a .csv file first.');
      return;
    }
    if (importKind === 'employees') {
      const res = parseEmployeesCsvDryRun(csvText, {
        defaultCurrency: company.base_currency_code,
        currencyScale: company.currency_minor_scale,
      });
      setEmpPreview(res);
    } else {
      const res = parseWorkLogsCsvDryRun(csvText, {
        units: workspace.units,
        employees: workspace.employees,
      });
      setWlPreview(res);
    }
  };

  const ensurePayCycle = async (): Promise<PayCycle> => {
    const existing = workspace.payCycles.find((pc) => pc.financial_year_id === activeFy.id);
    if (existing) return existing;
    const now = new Date().toISOString();
    const created: PayCycle = {
      id: makeEntityId('cyc'),
      company_id: company.id,
      financial_year_id: activeFy.id,
      label: `${activeFy.label} Default`,
      cycle_type: company.default_pay_cycle,
      start_date: activeFy.start_date,
      end_date: activeFy.end_date,
      status: 'open',
      exchange_rate_e6: '1000000',
      settled_at: null,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    };
    await getStorageAdapter().payCycles.upsert(created);
    return created;
  };

  const handleCommit = async () => {
    setCommitting(true);
    setStatusMessage(null);
    try {
      const adapter = getStorageAdapter();
      const cycle = await ensurePayCycle();
      if (importKind === 'employees' && empPreview && empPreview.validRows.length > 0) {
        const res = await commitEmployeesImport({
          adapter,
          rows: empPreview.validRows,
          companyId: company.id,
          activeFyId: activeFy.id,
          payCycleId: cycle.id,
          roles: workspace.rolesPermissions,
          actorUserId,
        });
        setStatusMessage(
          `Committed ${res.insertedEmployees} employee(s) and ${res.insertedOpenings} opening balance(s) atomically.`,
        );
        await onImported();
      } else if (importKind === 'work_logs' && wlPreview && wlPreview.validRows.length > 0) {
        const res = await commitWorkLogsImport({
          adapter,
          rows: wlPreview.validRows,
          companyId: company.id,
          activeFyId: activeFy.id,
          payCycle: cycle,
          employees: workspace.employees,
          units: workspace.units,
          rateCards: workspace.rateCards,
          actorUserId,
        });
        setStatusMessage(
          `Committed ${res.inserted} work log(s) atomically${res.skippedNoRate > 0 ? ` (${res.skippedNoRate} skipped — no matching rate card)` : ''}.`,
        );
        await onImported();
      }
    } finally {
      setCommitting(false);
    }
  };

  const activePreview = importKind === 'employees' ? empPreview : wlPreview;
  const placeholder =
    importKind === 'employees'
      ? 'employee_code,full_name,phone,role,work_mode,currency,base_salary,opening_balance,joined_on\nEMP-101,Rohan Verma,+919876543210,Operator,unit,INR,0,500.00,2026-04-01'
      : 'employee_code,unit_code,work_date,entry_type,quantity,notes\nEMP-001,PCS,2026-04-05,unit,40,Morning shift';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bulk CSV Import"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        className="w-full max-w-2xl rounded-xl border p-6 shadow-xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Bulk CSV Import (Dry-Run + Zod Validation)</h2>
          <button type="button" onClick={onClose} aria-label="Close modal">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setImportKind('employees');
              resetPreview();
            }}
            className="rounded-md px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: importKind === 'employees' ? 'var(--accent)' : 'var(--bg-subtle)',
              color: importKind === 'employees' ? 'var(--accent-contrast)' : 'var(--text-primary)',
            }}
          >
            Employees CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setImportKind('work_logs');
              resetPreview();
            }}
            className="rounded-md px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: importKind === 'work_logs' ? 'var(--accent)' : 'var(--bg-subtle)',
              color: importKind === 'work_logs' ? 'var(--accent-contrast)' : 'var(--text-primary)',
            }}
          >
            Work Logs CSV
          </button>

          <label
            className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Upload className="h-3.5 w-3.5" /> Choose .csv file
            <input type="file" accept=".csv,text/csv" onChange={handleFilePick} className="hidden" />
          </label>
        </div>

        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            resetPreview();
          }}
          placeholder={placeholder}
          className="mt-3 w-full rounded-lg border p-3 font-mono text-xs"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        />

        {statusMessage && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
          >
            {statusMessage}
          </div>
        )}

        {activePreview && (
          <div
            className="mt-3 space-y-2 rounded-lg border p-3 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center gap-3 font-semibold">
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                <CheckCircle2 className="h-4 w-4" /> Valid: {activePreview.validRows.length} / {activePreview.totalRows}
              </span>
              {activePreview.errors.length > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-600">
                  <AlertTriangle className="h-4 w-4" /> Errors: {activePreview.errors.length} row(s)
                </span>
              )}
            </div>

            {activePreview.errors.length > 0 && (
              <ul className="max-h-32 space-y-1 overflow-y-auto font-mono text-[11px] text-amber-700">
                {activePreview.errors.map((err) => (
                  <li key={err.rowNumber}>
                    Row {err.rowNumber}: {err.messages.join(' · ')}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-xs font-medium"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDryRun}
            className="rounded-lg border px-4 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
          >
            Validate (Dry-Run)
          </button>
          <button
            type="button"
            disabled={committing || !activePreview || activePreview.validRows.length === 0}
            onClick={handleCommit}
            className="rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {committing ? 'Importing...' : `Commit ${activePreview?.validRows.length ?? 0} Valid Row(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
