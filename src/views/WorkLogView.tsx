import { useMemo, useState } from 'react';
import { Camera, CheckCircle2, ClipboardPlus, Layers, ShoppingCart, Trash2, X, XCircle } from 'lucide-react';
import {
  compressImageToWebP,
  formatBytes,
  type CompressedPhotoResult,
} from '../utils/imageCompressor';
import { FyImpactPreviewModal } from '../components/FyImpactPreviewModal';
import { TablePagination } from '../components/TablePagination';
import {
  TransactionDetailScreen,
  type TransactionDetailData,
} from '../components/TransactionDetailScreen';
import { WorkDoneCartScreen } from '../components/WorkDoneCartScreen';
import { computeEmployeeLiveBalance } from '../core/interconnectedBalance';
import {
  computeFyRolloverPreviewDiff,
  type FyRolloverPreviewDiff,
} from '../core/fyRollover';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  minorToDecimalString,
  mulRate,
  parseScaledQuantity,
  sumMinor,
} from '../core/money';
import { resolveEffectiveRate } from '../core/payrollEngine';
import type {
  Company,
  FinancialYear,
  PayCycle,
  RolePermissions,
  WorkLog,
  WorkLogApprovalStatus,
  WorkLogEntryType,
} from '../core/types';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import { hasPermission } from '../security/rbac';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';

interface WorkLogViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole?: RolePermissions | null;
  onRefresh: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

const ENTRY_TYPES: readonly WorkLogEntryType[] = [
  'unit',
  'task',
  'hourly',
  'overtime',
  'attendance',
  'shift',
];

export function WorkLogView({
  workspace,
  company,
  activeFy,
  activeRole = null,
  onRefresh,
  onClockSkew,
}: WorkLogViewProps) {
  const canApprove =
    hasPermission(activeRole, 'editRates') ||
    activeRole?.name === 'Owner' ||
    activeRole?.name === 'Manager';
  const activeEmployees = useMemo(
    () => workspace.employees.filter((e) => e.status === 'active'),
    [workspace.employees],
  );
  const fyCycles = useMemo(
    () => workspace.payCycles.filter((pc) => pc.financial_year_id === activeFy.id),
    [workspace.payCycles, activeFy.id],
  );

  const [entryMode, setEntryMode] = useState<'single' | 'bulk'>('single');
  const [cartOpen, setCartOpen] = useState(false);
  const [detailData, setDetailData] = useState<TransactionDetailData | null>(null);
  const [workDate, setWorkDate] = useState<string>(
    activeFy.is_current === 1 ? '2026-04-06' : activeFy.end_date,
  );
  const [employeeId, setEmployeeId] = useState<string>(activeEmployees[0]?.id ?? '');
  const [unitId, setUnitId] = useState<string>(workspace.units[0]?.id ?? '');
  const [entryType, setEntryType] = useState<WorkLogEntryType>('unit');
  const [qtyInput, setQtyInput] = useState<string>('10');
  const [notes, setNotes] = useState<string>('');
  const [bulkQtyMap, setBulkQtyMap] = useState<Record<string, string>>({});
  const [attachedPhoto, setAttachedPhoto] = useState<CompressedPhotoResult | null>(null);
  const [lightboxLog, setLightboxLog] = useState<WorkLog | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // History filters & pagination (keeps 10,000+ rows snappy)
  const [filterEmp, setFilterEmp] = useState('all');
  const [filterUnit, setFilterUnit] = useState('all');
  const [filterDate, setFilterDate] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 100;

  // Pending past-FY impact preview
  const [pendingDiff, setPendingDiff] = useState<FyRolloverPreviewDiff | null>(null);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);
  const [committing, setCommitting] = useState(false);

  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);
  const unitMap = useMemo(() => new Map(workspace.units.map((u) => [u.id, u])), [workspace.units]);

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const selectedEmp = empMap.get(employeeId || activeEmployees[0]?.id || '');
  const selectedUnit = unitMap.get(unitId || workspace.units[0]?.id || '');

  // Live bigint gross preview for single entry
  const livePreview = useMemo(() => {
    if (!selectedEmp || !selectedUnit) return null;
    const rateCard = resolveEffectiveRate({
      rateCards: workspace.rateCards,
      unitId: selectedUnit.id,
      employeeId: selectedEmp.id,
      roleId: selectedEmp.role_id,
      asOfDate: workDate,
    });
    if (!rateCard) return { rateCard: null, grossMinor: 0n, qtyScaled: 0n };
    try {
      const qtyScaled = parseScaledQuantity(qtyInput || '0', selectedUnit.decimal_places);
      const grossMinor = mulRate(
        qtyScaled,
        selectedUnit.decimal_places,
        deserializeMinor(rateCard.rate_minor),
      );
      return { rateCard, grossMinor, qtyScaled };
    } catch {
      return { rateCard, grossMinor: 0n, qtyScaled: 0n };
    }
  }, [selectedEmp, selectedUnit, workspace.rateCards, workDate, qtyInput]);

  const ensurePayCycle = async (): Promise<PayCycle> => {
    if (fyCycles.length > 0) return fyCycles[0]!;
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

  const guardAndRunWithFyPreview = async (
    deltas: { employeeId: string; deltaMinor: bigint; reason: string }[],
    commitFn: () => Promise<void>,
  ) => {
    const adapter = getStorageAdapter();
    const skew = await checkClockSkew(adapter);
    if (skew.isSkewed) {
      onClockSkew(skew);
      return;
    }

    if (activeFy.is_current === 0) {
      const nextFy = workspace.financialYears.find((f) => f.is_current === 1);
      const diff = computeFyRolloverPreviewDiff({
        editedFiscalYearLabel: activeFy.label,
        targetNextFiscalYearLabel: nextFy?.label ?? 'Current FY',
        snapshots: workspace.employees.map((e) => {
          const pastClosing = sumMinor(
            workspace.workLogs
              .filter((w) => w.financial_year_id === activeFy.id && w.employee_id === e.id)
              .map((w) => deserializeMinor(w.computed_amount_minor)),
          );
          return {
            employeeId: e.id,
            employeeName: e.full_name,
            currentPastFyClosingMinor: pastClosing,
            currentOpeningBalanceMinor: pastClosing,
          };
        }),
        proposedDeltas: deltas,
      });
      setPendingDiff(diff);
      setPendingAction(() => commitFn);
      return;
    }

    await commitFn();
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedEmp || !selectedUnit || !livePreview?.rateCard) {
      setFeedback('Select an employee, unit, and ensure an effective rate card exists.');
      return;
    }
    if (livePreview.qtyScaled <= 0n) {
      setFeedback('Quantity must be greater than zero.');
      return;
    }

    const commit = async () => {
      const adapter = getStorageAdapter();
      const cycle = await ensurePayCycle();
      const now = new Date().toISOString();
      const log: WorkLog = {
        id: makeEntityId('wl'),
        company_id: company.id,
        financial_year_id: activeFy.id,
        pay_cycle_id: cycle.id,
        employee_id: selectedEmp.id,
        unit_id: selectedUnit.id,
        work_date: workDate,
        entry_type: entryType,
        quantity_scaled: livePreview.qtyScaled.toString(10),
        applied_rate_card_id: livePreview.rateCard!.id,
        applied_rate_minor: livePreview.rateCard!.rate_minor,
        currency_code: livePreview.rateCard!.currency_code,
        exchange_rate_e6: cycle.exchange_rate_e6,
        computed_amount_minor: livePreview.grossMinor.toString(10),
        photo_proof_id: attachedPhoto?.id,
        photo_proof_hash: attachedPhoto?.sha256,
        photo_proof_thumb_data_url: attachedPhoto?.dataUrl,
        is_deleted: 0,
        notes: notes.trim() || null,
        created_by: workspace.users[0]?.id ?? 'usr-owner',
        created_at: now,
        updated_at: now,
      };
      await adapter.workLogs.upsert(log);
      await adapter.auditLog.append({
        id: makeEntityId('aud'),
        company_id: company.id,
        user_id: workspace.users[0]?.id ?? 'usr-owner',
        timestamp: now,
        entity_type: 'work_logs',
        entity_id: log.id,
        action: activeFy.is_current === 0 ? 'past_fy_edit' : 'create',
        field_name: 'computed_amount_minor',
        old_value: null,
        new_value: log.computed_amount_minor,
        reason: notes.trim() || 'Daily work log entry',
        is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      });
      setNotes('');
      setAttachedPhoto(null);
      setFeedback(`Logged ${fmt(livePreview.grossMinor, livePreview.rateCard!.currency_code)} for ${selectedEmp.full_name}.`);
      await onRefresh();
    };

    await guardAndRunWithFyPreview(
      [
        {
          employeeId: selectedEmp.id,
          deltaMinor: livePreview.grossMinor,
          reason: `New work log on ${workDate}`,
        },
      ],
      commit,
    );
  };

  const handleSaveBulk = async () => {
    setFeedback(null);
    if (!selectedUnit) {
      setFeedback('Select a unit for bulk logging.');
      return;
    }

    const itemsToInsert: { emp: typeof activeEmployees[number]; qtyScaled: bigint; grossMinor: bigint; rateCardId: string; rateMinor: string; currency: string }[] = [];
    for (const emp of activeEmployees) {
      const raw = (bulkQtyMap[emp.id] ?? '').trim();
      if (!raw) continue;
      const rc = resolveEffectiveRate({
        rateCards: workspace.rateCards,
        unitId: selectedUnit.id,
        employeeId: emp.id,
        roleId: emp.role_id,
        asOfDate: workDate,
      });
      if (!rc) continue;
      try {
        const qtyScaled = parseScaledQuantity(raw, selectedUnit.decimal_places);
        if (qtyScaled <= 0n) continue;
        const grossMinor = mulRate(qtyScaled, selectedUnit.decimal_places, deserializeMinor(rc.rate_minor));
        itemsToInsert.push({
          emp,
          qtyScaled,
          grossMinor,
          rateCardId: rc.id,
          rateMinor: rc.rate_minor,
          currency: rc.currency_code,
        });
      } catch {
        // skip invalid cell
      }
    }

    if (itemsToInsert.length === 0) {
      setFeedback('Enter at least one valid positive quantity with an effective rate.');
      return;
    }

    const commit = async () => {
      const adapter = getStorageAdapter();
      const cycle = await ensurePayCycle();
      const now = new Date().toISOString();
      const logs: WorkLog[] = itemsToInsert.map((item) => ({
        id: makeEntityId('wl'),
        company_id: company.id,
        financial_year_id: activeFy.id,
        pay_cycle_id: cycle.id,
        employee_id: item.emp.id,
        unit_id: selectedUnit.id,
        work_date: workDate,
        entry_type: entryType,
        quantity_scaled: item.qtyScaled.toString(10),
        applied_rate_card_id: item.rateCardId,
        applied_rate_minor: item.rateMinor,
        currency_code: item.currency,
        exchange_rate_e6: cycle.exchange_rate_e6,
        computed_amount_minor: item.grossMinor.toString(10),
        is_deleted: 0,
        notes: 'Bulk team log',
        created_by: workspace.users[0]?.id ?? 'usr-owner',
        created_at: now,
        updated_at: now,
      }));
      await adapter.workLogs.upsertMany(logs);
      setBulkQtyMap({});
      setFeedback(`Saved ${logs.length} team work log(s) for ${workDate}.`);
      await onRefresh();
    };

    await guardAndRunWithFyPreview(
      itemsToInsert.map((item) => ({
        employeeId: item.emp.id,
        deltaMinor: item.grossMinor,
        reason: `Bulk log on ${workDate}`,
      })),
      commit,
    );
  };

  const handleSetApprovalStatus = async (log: WorkLog, nextStatus: WorkLogApprovalStatus) => {
    if (!canApprove) {
      setFeedback('RBAC: Approving or rejecting work logs requires Owner/Manager or Edit Rates permission.');
      return;
    }
    const adapter = getStorageAdapter();
    const now = new Date().toISOString();
    await adapter.workLogs.upsert({
      ...log,
      approval_status: nextStatus,
      updated_at: now,
    });
    await adapter.auditLog.append({
      id: makeEntityId('aud'),
      company_id: company.id,
      user_id: workspace.users[0]?.id ?? 'usr-owner',
      timestamp: now,
      entity_type: 'work_logs',
      entity_id: log.id,
      action: 'update',
      field_name: 'approval_status',
      old_value: log.approval_status ?? 'approved',
      new_value: nextStatus,
      reason: `Supervisor marked work log as ${nextStatus}`,
      is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    });
    setFeedback(`Work log marked ${nextStatus}.`);
    await onRefresh();
  };

  const handleSoftDeleteLog = async (log: WorkLog) => {
    const commit = async () => {
      const adapter = getStorageAdapter();
      const now = new Date().toISOString();
      await adapter.workLogs.softDelete(log.id, now);
      await adapter.auditLog.append({
        id: makeEntityId('aud'),
        company_id: company.id,
        user_id: workspace.users[0]?.id ?? 'usr-owner',
        timestamp: now,
        entity_type: 'work_logs',
        entity_id: log.id,
        action: activeFy.is_current === 0 ? 'past_fy_edit' : 'soft_delete',
        field_name: 'is_deleted',
        old_value: '0',
        new_value: '1',
        reason: 'Soft-deleted work log (retained in audit trail)',
        is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      });
      await onRefresh();
    };

    await guardAndRunWithFyPreview(
      [
        {
          employeeId: log.employee_id,
          deltaMinor: -deserializeMinor(log.computed_amount_minor),
          reason: `Soft-delete log from ${log.work_date}`,
        },
      ],
      commit,
    );
  };

  const filteredHistory = useMemo(() => {
    return workspace.workLogs.filter((wl) => {
      if (wl.financial_year_id !== activeFy.id) return false;
      if (filterEmp !== 'all' && wl.employee_id !== filterEmp) return false;
      if (filterUnit !== 'all' && wl.unit_id !== filterUnit) return false;
      if (filterDate && wl.work_date !== filterDate) return false;
      return true;
    });
  }, [workspace.workLogs, activeFy.id, filterEmp, filterUnit, filterDate]);

  const paginatedHistory = useMemo(() => {
    const start = (historyPage - 1) * PAGE_SIZE;
    return filteredHistory.slice(start, start + PAGE_SIZE);
  }, [filteredHistory, historyPage]);

  return (
    <div className="space-y-5">
      {/* Entry Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-lg border p-1"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <button
            type="button"
            onClick={() => setEntryMode('single')}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: entryMode === 'single' ? 'var(--accent)' : 'transparent',
              color: entryMode === 'single' ? 'var(--accent-contrast)' : 'var(--text-primary)',
            }}
          >
            <ClipboardPlus className="h-3.5 w-3.5" /> Single Entry
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('bulk')}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: entryMode === 'bulk' ? 'var(--accent)' : 'transparent',
              color: entryMode === 'bulk' ? 'var(--accent-contrast)' : 'var(--text-primary)',
            }}
          >
            <Layers className="h-3.5 w-3.5" /> Bulk Team Grid (Tab/Enter)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <ShoppingCart className="h-3.5 w-3.5" /> + Add Work Done (Cart)
          </button>
          <label className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Work Date:
          </label>
          <input
            type="date"
            value={workDate}
            onChange={(e) => setWorkDate(e.target.value)}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          />
        </div>
      </div>

      {feedback && (
        <div
          className="rounded-lg border px-4 py-2 text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
        >
          {feedback}
        </div>
      )}

      {entryMode === 'single' ? (
        <form
          onSubmit={handleSaveSingle}
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="text-xs font-semibold">Employee</label>
              <select
                value={employeeId || activeEmployees[0]?.id || ''}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="mt-1 w-full rounded-md border px-2.5 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                {activeEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold">Unit</label>
              <select
                value={unitId || workspace.units[0]?.id || ''}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full rounded-md border px-2.5 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                {workspace.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name} ({u.decimal_places}dp)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold">Type</label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as WorkLogEntryType)}
                className="mt-1 w-full rounded-md border px-2.5 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                {ENTRY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold">
                Quantity {selectedUnit ? `(${selectedUnit.decimal_places}dp)` : ''}
              </label>
              <input
                type="text"
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="mt-1 w-full rounded-md border px-2.5 py-2 font-mono text-sm tabular-nums"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </div>

            <div>
              <label className="text-xs font-semibold">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Batch / job ref..."
                className="mt-1 w-full rounded-md border px-2.5 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </div>
          </div>

          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <div className="text-xs">
              {livePreview?.rateCard ? (
                <span>
                  Resolved Rate ({livePreview.rateCard.scope_level}):{' '}
                  <strong className="font-mono tabular-nums">
                    {fmt(
                      deserializeMinor(livePreview.rateCard.rate_minor),
                      livePreview.rateCard.currency_code,
                    )}
                  </strong>{' '}
                  · Live Gross:{' '}
                  <strong className="font-mono text-sm tabular-nums" style={{ color: 'var(--accent)' }}>
                    {fmt(livePreview.grossMinor, livePreview.rateCard.currency_code)}
                  </strong>
                </span>
              ) : (
                <span className="font-semibold text-amber-600">
                  No effective rate card found for this employee/unit on {workDate}.
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
              >
                <Camera className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>Attach Photo Proof</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setFeedback(null);
                    try {
                      const compressed = await compressImageToWebP(file);
                      setAttachedPhoto(compressed);
                      setFeedback(
                        `Photo compressed: ${formatBytes(compressed.originalBytes)} → ${formatBytes(compressed.compressedBytes)} ${compressed.mimeType === 'image/webp' ? 'WebP' : 'JPEG'}`,
                      );
                    } catch (err) {
                      setFeedback(err instanceof Error ? err.message : 'Image compression failed.');
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>
              {attachedPhoto && (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                  style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
                >
                  {formatBytes(attachedPhoto.originalBytes)} → {formatBytes(attachedPhoto.compressedBytes)}{' '}
                  {attachedPhoto.mimeType === 'image/webp' ? 'WebP' : 'JPEG'}
                  <button
                    type="button"
                    aria-label="Remove attached photo"
                    onClick={() => setAttachedPhoto(null)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              <button
                type="submit"
                disabled={!livePreview?.rateCard}
                className="rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Save Work Log
              </button>
            </div>
          </div>
        </form>
      ) : (
        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <label className="font-semibold">Unit for Team Grid:</label>
              <select
                value={unitId || workspace.units[0]?.id || ''}
                onChange={(e) => setUnitId(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                {workspace.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleSaveBulk}
              className="rounded-lg px-4 py-2 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              Commit All Entered Rows
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-3 py-2 text-xs font-semibold">Employee</th>
                  <th className="px-3 py-2 text-xs font-semibold">Resolved Rate</th>
                  <th className="px-3 py-2 text-xs font-semibold">Quantity ({selectedUnit?.code ?? ''})</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold">Live Gross</th>
                </tr>
              </thead>
              <tbody>
                {activeEmployees.map((emp) => {
                  const rc = selectedUnit
                    ? resolveEffectiveRate({
                        rateCards: workspace.rateCards,
                        unitId: selectedUnit.id,
                        employeeId: emp.id,
                        roleId: emp.role_id,
                        asOfDate: workDate,
                      })
                    : null;
                  const raw = bulkQtyMap[emp.id] ?? '';
                  let rowGross = 0n;
                  if (rc && selectedUnit && raw.trim()) {
                    try {
                      const q = parseScaledQuantity(raw, selectedUnit.decimal_places);
                      rowGross = mulRate(q, selectedUnit.decimal_places, deserializeMinor(rc.rate_minor));
                    } catch {
                      rowGross = 0n;
                    }
                  }
                  return (
                    <tr key={emp.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                      <td className="px-3 py-2 font-medium">
                        {emp.full_name}{' '}
                        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                          ({emp.employee_code})
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs tabular-nums">
                        {rc ? `${fmt(deserializeMinor(rc.rate_minor), rc.currency_code)} (${rc.scope_level})` : 'No rate'}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={raw}
                          onChange={(e) =>
                            setBulkQtyMap((prev) => ({ ...prev, [emp.id]: e.target.value }))
                          }
                          placeholder="0"
                          className="w-28 rounded-md border px-2 py-1 font-mono text-sm tabular-nums"
                          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs font-semibold tabular-nums">
                        {rowGross > 0n ? fmt(rowGross, rc?.currency_code) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* History Table */}
      <section
        className="rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-sm font-bold">Work Log History ({activeFy.label})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter logs by employee"
              value={filterEmp}
              onChange={(e) => setFilterEmp(e.target.value)}
              className="rounded-md border px-2 py-1 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="all">All Employees</option>
              {workspace.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter logs by unit"
              value={filterUnit}
              onChange={(e) => setFilterUnit(e.target.value)}
              className="rounded-md border px-2 py-1 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="all">All Units</option>
              {workspace.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Filter logs by date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-md border px-2 py-1 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-4 py-2 font-semibold">Date</th>
                <th className="px-4 py-2 font-semibold">Employee</th>
                <th className="px-4 py-2 font-semibold">Unit / Type</th>
                <th className="px-4 py-2 text-right font-semibold">Qty</th>
                <th className="px-4 py-2 text-right font-semibold">Rate</th>
                <th className="px-4 py-2 text-right font-semibold">Gross</th>
                <th className="px-4 py-2 font-semibold">Status</th>
                <th className="px-4 py-2 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {paginatedHistory.map((log) => {
                const emp = empMap.get(log.employee_id);
                const unit = unitMap.get(log.unit_id);
                const status: WorkLogApprovalStatus = log.approval_status ?? 'approved';
                const rejScaled = log.rejected_qty_scaled ? deserializeMinor(log.rejected_qty_scaled) : 0n;
                return (
                  <tr
                    key={log.id}
                    onClick={() => {
                      if (window.getSelection()?.toString().trim()) return;
                      const bal = computeEmployeeLiveBalance(workspace, log.employee_id, activeFy.id);
                      setDetailData({
                        id: log.id,
                        kindLabel: 'Work Done',
                        employeeName: emp?.full_name ?? log.employee_id,
                        employeeCode: emp?.employee_code ?? '',
                        date: formatDate(log.work_date, company.date_format),
                        status,
                        amountFormatted: fmt(deserializeMinor(log.computed_amount_minor), log.currency_code),
                        notes: log.notes ?? '',
                        updatedAt: log.updated_at,
                        metadataRows: [
                          { label: 'Unit / Type', value: `${unit?.code ?? log.unit_id} · ${log.entry_type}` },
                          {
                            label: 'Quantity',
                            value: minorToDecimalString(deserializeMinor(log.quantity_scaled), unit?.decimal_places ?? 0),
                          },
                          {
                            label: 'Rework / Rejected',
                            value: minorToDecimalString(rejScaled, unit?.decimal_places ?? 0),
                          },
                          {
                            label: 'Applied Rate',
                            value: fmt(deserializeMinor(log.applied_rate_minor), log.currency_code),
                          },
                          {
                            label: 'Employee Total Earned (FY)',
                            value: fmt(bal.totalWorkDoneMinor),
                          },
                          {
                            label: 'Employee Net Balance',
                            value: fmt(bal.netDueMinor),
                          },
                        ],
                        canReverse: log.is_deleted === 0,
                        onReverse: async () => handleSoftDeleteLog(log),
                      });
                    }}
                    className="cursor-pointer border-t transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <td className="px-4 py-2 font-mono">{formatDate(log.work_date, company.date_format)}</td>
                    <td className="px-4 py-2 font-medium">{emp?.full_name ?? log.employee_id}</td>
                    <td className="px-4 py-2">{unit?.code ?? log.unit_id} · {log.entry_type}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {minorToDecimalString(deserializeMinor(log.quantity_scaled), unit?.decimal_places ?? 0)}
                      {rejScaled > 0n && (
                        <div className="text-[10px] text-amber-600">
                          -{minorToDecimalString(rejScaled, unit?.decimal_places ?? 0)} rej
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {fmt(deserializeMinor(log.applied_rate_minor), log.currency_code)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                      {fmt(deserializeMinor(log.computed_amount_minor), log.currency_code)}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor:
                              status === 'approved'
                                ? 'var(--accent-soft)'
                                : 'var(--warning-bg)',
                            color:
                              status === 'approved'
                                ? 'var(--text-primary)'
                                : 'var(--warning-text)',
                          }}
                        >
                          {status}
                        </span>
                        {log.photo_proof_thumb_data_url && (
                          <button
                            type="button"
                            onClick={() => setLightboxLog(log)}
                            title="Inspect photo proof"
                            className="inline-flex h-6 w-6 overflow-hidden rounded border"
                            style={{ borderColor: 'var(--accent)' }}
                          >
                            <img
                              src={log.photo_proof_thumb_data_url}
                              alt="Work log proof"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canApprove && status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleSetApprovalStatus(log, 'approved')}
                            title="Approve work log"
                            className="rounded border p-1"
                            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canApprove && status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleSetApprovalStatus(log, 'rejected')}
                            title="Reject work log (excluded from payroll)"
                            className="rounded border p-1"
                            style={{ borderColor: 'var(--warning-border)', color: 'var(--warning-text)' }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSoftDeleteLog(log);
                          }}
                          title="Soft-delete log (audit logged)"
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px]"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <Trash2 className="h-3 w-3" /> Soft Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredHistory.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No work logs recorded for these filters in {activeFy.label}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          totalItems={filteredHistory.length}
          pageSize={PAGE_SIZE}
          currentPage={historyPage}
          onPageChange={setHistoryPage}
        />
      </section>

      <FyImpactPreviewModal
        diff={pendingDiff}
        currencyCode={company.base_currency_code}
        currencyScale={company.currency_minor_scale}
        numberLocale={company.number_locale}
        busy={committing}
        onCancel={() => {
          setPendingDiff(null);
          setPendingAction(null);
        }}
        onConfirm={async () => {
          if (!pendingAction) return;
          setCommitting(true);
          try {
            await pendingAction();
            setPendingDiff(null);
            setPendingAction(null);
          } finally {
            setCommitting(false);
          }
        }}
      />

      {/* Photo Proof Lightbox Modal */}
      {lightboxLog && lightboxLog.photo_proof_thumb_data_url && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo proof lightbox"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setLightboxLog(null)}
        >
          <div
            className="w-full max-w-xl rounded-xl border p-4 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <div>
                <h3 className="text-sm font-bold">
                  Photo Proof — {empMap.get(lightboxLog.employee_id)?.full_name ?? lightboxLog.employee_id}
                </h3>
                <p className="font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  {lightboxLog.work_date} · SHA-256: {lightboxLog.photo_proof_hash?.slice(0, 16) ?? '—'}…
                </p>
              </div>
              <button type="button" onClick={() => setLightboxLog(null)} aria-label="Close lightbox">
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={lightboxLog.photo_proof_thumb_data_url}
              alt="Full work log proof"
              className="max-h-[60vh] w-full rounded-lg border object-contain bg-black/5"
              style={{ borderColor: 'var(--border-color)' }}
            />
            {canApprove && (
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await handleSetApprovalStatus(lightboxLog, 'rejected');
                    setLightboxLog(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: 'var(--warning-border)', color: 'var(--warning-text)', backgroundColor: 'var(--warning-bg)' }}
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject Log
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await handleSetApprovalStatus(lightboxLog, 'approved');
                    setLightboxLog(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve Log
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {cartOpen && (
        <WorkDoneCartScreen
          workspace={workspace}
          company={company}
          activeFy={activeFy}
          actorUserId={workspace.users[0]?.id ?? 'usr-owner'}
          onClose={() => setCartOpen(false)}
          onSaved={onRefresh}
          onClockSkew={onClockSkew}
        />
      )}

      <TransactionDetailScreen detail={detailData} onClose={() => setDetailData(null)} />
    </div>
  );
}
