import { Suspense, lazy, useMemo, useState } from 'react';
import {
  Download,
  HandCoins,
  MessageCircle,
  Printer,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import { FyImpactPreviewModal } from '../components/FyImpactPreviewModal';
import { TablePagination } from '../components/TablePagination';
import {
  TransactionDetailScreen,
  type TransactionDetailData,
} from '../components/TransactionDetailScreen';
import { computeEmployeeLiveBalance } from '../core/interconnectedBalance';

const PayslipPreviewModal = lazy(() =>
  import('../components/PayslipPreviewModal').then((m) => ({ default: m.PayslipPreviewModal })),
);
import {
  computeFyRolloverPreviewDiff,
  type FyRolloverPreviewDiff,
} from '../core/fyRollover';
import {
  convertToBaseMinor,
  type ConsolidationMode,
} from '../core/fxReport';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  parseDecimalToMinor,
  sumMinor,
} from '../core/money';
import { calculatePayroll, type DeductionItem } from '../core/payrollEngine';
import type {
  Company,
  DeductionPriority,
  Employee,
  FinancialYear,
  LedgerEntry,
  LedgerEntryKind,
  PayCycle,
  PayCycleType,
  PayoutMethod,
  PayoutSplit,
} from '../core/types';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import { useAppStore } from '../store/useAppStore';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  buildAdvanceOutstandingCsv,
  buildMusterRollCsv,
  buildWageRegisterCsv,
  buildWhatsAppUrl,
  downloadTextFile,
  type MusterStatus,
  type PayslipLayout,
  type PrintablePayslipData,
  type WhatsAppTemplateVars,
} from '../utils/export';

interface LedgerPayrollViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  onRefresh: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

const CYCLE_TYPES: readonly PayCycleType[] = [
  'daily',
  'weekly',
  'bi_weekly',
  'monthly',
  'yearly',
  'custom',
];

export function LedgerPayrollView({
  workspace,
  company,
  activeFy,
  onRefresh,
  onClockSkew,
}: LedgerPayrollViewProps) {
  const [cycleType, setCycleType] = useState<PayCycleType>(company.default_pay_cycle);
  const [cycleStart, setCycleStart] = useState<string>(activeFy.start_date);
  const [cycleEnd, setCycleEnd] = useState<string>(activeFy.end_date);
  const [printLayout, setPrintLayout] = useState<PayslipLayout>('a4');
  const [fxMode, setFxMode] = useState<ConsolidationMode>('consolidated');
  const [reportDeptFilter, setReportDeptFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [detailData, setDetailData] = useState<TransactionDetailData | null>(null);
  const LEDGER_PAGE_SIZE = 100;
  const [previewState, setPreviewState] = useState<{
    data: PrintablePayslipData;
    phone: string | null;
    waVars: WhatsAppTemplateVars;
  } | null>(null);

  // Advance / Loan Recorder modal
  const [advOpen, setAdvOpen] = useState(false);
  const [advEmpId, setAdvEmpId] = useState(workspace.employees[0]?.id ?? '');
  const [advKind, setAdvKind] = useState<'advance' | 'deduction_loan_emi' | 'deduction_fine'>('advance');
  const [advAmount, setAdvAmount] = useState('500.00');
  const [advReason, setAdvReason] = useState('');

  // Split Payout Settlement modal
  const [settleEmp, setSettleEmp] = useState<Employee | null>(null);
  const [splitRows, setSplitRows] = useState<
    { id: string; method: PayoutMethod; amount: string; reference: string }[]
  >([
    { id: 'sp-1', method: 'cash', amount: '', reference: '' },
    { id: 'sp-2', method: 'upi', amount: '', reference: '' },
  ]);

  // Past-FY impact preview
  const [pendingDiff, setPendingDiff] = useState<FyRolloverPreviewDiff | null>(null);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);
  const [committing, setCommitting] = useState(false);

  const roleMap = useMemo(
    () => new Map(workspace.rolesPermissions.map((r) => [r.id, r.name])),
    [workspace.rolesPermissions],
  );
  const empMap = useMemo(
    () => new Map(workspace.employees.map((e) => [e.id, e])),
    [workspace.employees],
  );

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const waTemplate = useMemo(() => {
    const row = workspace.settings.find(
      (s) => s.company_id === company.id && s.key === 'whatsapp_template',
    );
    return row ? (JSON.parse(row.value_json) as string) : DEFAULT_WHATSAPP_TEMPLATE;
  }, [workspace.settings, company.id]);

  // Deterministic payroll calculations per employee using src/core/payrollEngine.ts
  const employeeSummaries = useMemo(() => {
    return workspace.employees.map((emp) => {
      const empLogs = workspace.workLogs.filter(
        (w) =>
          w.financial_year_id === activeFy.id &&
          w.employee_id === emp.id &&
          w.work_date >= cycleStart &&
          w.work_date <= cycleEnd,
      );
      const empLedger = workspace.ledgerEntries.filter(
        (l) =>
          l.financial_year_id === activeFy.id &&
          l.employee_id === emp.id &&
          l.effective_date >= cycleStart &&
          l.effective_date <= cycleEnd,
      );

      const openingRollover = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'opening_balance')
          .map((l) =>
            l.direction === 'credit'
              ? deserializeMinor(l.amount_minor)
              : -deserializeMinor(l.amount_minor),
          ),
      );

      const allowancesMinor = empLedger
        .filter((l) => l.entry_kind === 'allowance' || l.entry_kind === 'target_bonus')
        .map((l) => deserializeMinor(l.amount_minor));

      const deductions: DeductionItem[] = empLedger
        .filter(
          (l) =>
            l.entry_kind === 'deduction_statutory' ||
            l.entry_kind === 'deduction_loan_emi' ||
            l.entry_kind === 'advance' ||
            l.entry_kind === 'deduction_fine',
        )
        .map((l) => ({
          id: l.id,
          label: l.reason ?? l.entry_kind,
          priority: (l.deduction_priority ?? 3) as DeductionPriority,
          amountMinor: deserializeMinor(l.amount_minor),
        }));

      const settledTotalMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'settlement')
          .map((l) => deserializeMinor(l.amount_minor)),
      );

      const reversedTotalMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'reversal')
          .map((l) =>
            l.direction === 'credit'
              ? deserializeMinor(l.amount_minor)
              : -deserializeMinor(l.amount_minor),
          ),
      );

      const unitTotalMinor = sumMinor(
        empLogs
          .filter((w) => (w.approval_status ?? 'approved') === 'approved')
          .map((w) => deserializeMinor(w.computed_amount_minor)),
      );

      const result = calculatePayroll({
        workMode: emp.work_mode,
        cycleStartDate: cycleStart,
        cycleEndDate: cycleEnd,
        joinedOn: emp.joined_on,
        exitedOn: emp.exited_on,
        openingBalanceRolloverMinor: openingRollover + reversedTotalMinor,
        baseSalaryMinor: deserializeMinor(emp.base_salary_minor),
        unitAndTaskLines:
          unitTotalMinor > 0n
            ? [{ quantityScaled: 1n, quantityDecimals: 0, rateMinor: unitTotalMinor }]
            : [],
        allowancesMinor,
        deductions,
        roundingRule: company.rounding_rule,
        currencyMinorScale: company.currency_minor_scale,
      });

      const netRemainingDueMinor =
        result.netPayableMinor > settledTotalMinor
          ? result.netPayableMinor - settledTotalMinor
          : 0n;

      return {
        employee: emp,
        result,
        settledTotalMinor,
        netRemainingDueMinor,
        logsCount: empLogs.length,
      };
    });
  }, [workspace.employees, workspace.workLogs, workspace.ledgerEntries, activeFy.id, cycleStart, cycleEnd, company.rounding_rule, company.currency_minor_scale]);

  const ensurePayCycle = async (): Promise<PayCycle> => {
    const existing = workspace.payCycles.find((pc) => pc.financial_year_id === activeFy.id);
    if (existing) return existing;
    const now = new Date().toISOString();
    const created: PayCycle = {
      id: makeEntityId('cyc'),
      company_id: company.id,
      financial_year_id: activeFy.id,
      label: `${cycleType.toUpperCase()} (${cycleStart})`,
      cycle_type: cycleType,
      start_date: cycleStart,
      end_date: cycleEnd,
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

  const guardAndCommit = async (
    empId: string,
    deltaMinor: bigint,
    reason: string,
    commitFn: () => Promise<void>,
  ) => {
    const adapter = getStorageAdapter();
    const skew = await checkClockSkew(adapter);
    if (skew.isSkewed) {
      onClockSkew(skew);
      return;
    }

    if (activeFy.is_current === 0) {
      const emp = empMap.get(empId);
      const nextFy = workspace.financialYears.find((f) => f.is_current === 1);
      const diff = computeFyRolloverPreviewDiff({
        editedFiscalYearLabel: activeFy.label,
        targetNextFiscalYearLabel: nextFy?.label ?? 'Current FY',
        snapshots: [
          {
            employeeId: empId,
            employeeName: emp?.full_name ?? empId,
            currentPastFyClosingMinor: 0n,
            currentOpeningBalanceMinor: 0n,
          },
        ],
        proposedDeltas: [{ employeeId: empId, deltaMinor, reason }],
      });
      setPendingDiff(diff);
      setPendingAction(() => commitFn);
      return;
    }

    await commitFn();
  };

  const handleRecordAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const targetEmpId = advEmpId || workspace.employees[0]?.id;
    if (!targetEmpId) return;

    let amountMinor: bigint;
    try {
      amountMinor = parseDecimalToMinor(advAmount, company.currency_minor_scale);
      if (amountMinor <= 0n) throw new Error('must be positive');
    } catch {
      setFeedback('Enter a valid positive amount.');
      return;
    }

    const priority: DeductionPriority =
      advKind === 'deduction_loan_emi' ? 2 : advKind === 'advance' ? 3 : 4;

    const commit = async () => {
      const adapter = getStorageAdapter();
      const cycle = await ensurePayCycle();
      const now = new Date().toISOString();
      const entry: LedgerEntry = {
        id: makeEntityId('led'),
        company_id: company.id,
        financial_year_id: activeFy.id,
        pay_cycle_id: cycle.id,
        employee_id: targetEmpId,
        entry_kind: advKind as LedgerEntryKind,
        deduction_priority: priority,
        direction: 'debit',
        amount_minor: amountMinor.toString(10),
        currency_code: company.base_currency_code,
        exchange_rate_e6: cycle.exchange_rate_e6,
        effective_date: new Date().toISOString().slice(0, 10),
        reverses_entry_id: null,
        is_deleted: 0,
        reason: advReason.trim() || advKind,
        created_by: workspace.users[0]?.id ?? 'usr-owner',
        created_at: now,
        updated_at: now,
      };
      await adapter.ledgerEntries.upsert(entry);
      await adapter.auditLog.append({
        id: makeEntityId('aud'),
        company_id: company.id,
        user_id: workspace.users[0]?.id ?? 'usr-owner',
        timestamp: now,
        entity_type: 'ledger_entries',
        entity_id: entry.id,
        action: activeFy.is_current === 0 ? 'past_fy_edit' : 'create',
        field_name: 'amount_minor',
        old_value: null,
        new_value: entry.amount_minor,
        reason: entry.reason,
        is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      });
      setAdvOpen(false);
      setAdvReason('');
      setFeedback(`Recorded ${advKind} of ${fmt(amountMinor)}.`);
      await onRefresh();
    };

    await guardAndCommit(targetEmpId, -amountMinor, advReason || advKind, commit);
  };

  const handleConfirmSplitPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleEmp) return;
    setFeedback(null);

    const parsedSplits: { method: PayoutMethod; amountMinor: bigint; reference: string | null }[] = [];
    for (const row of splitRows) {
      if (!row.amount.trim()) continue;
      try {
        const amt = parseDecimalToMinor(row.amount, company.currency_minor_scale);
        if (amt > 0n) {
          parsedSplits.push({
            method: row.method,
            amountMinor: amt,
            reference: row.reference.trim() || null,
          });
        }
      } catch {
        setFeedback('One or more payout split amounts are invalid.');
        return;
      }
    }

    const totalMinor = sumMinor(parsedSplits.map((s) => s.amountMinor));
    if (totalMinor <= 0n) {
      setFeedback('Enter at least one positive split payout amount.');
      return;
    }

    const emp = settleEmp;
    const commit = async () => {
      const adapter = getStorageAdapter();
      const cycle = await ensurePayCycle();
      const now = new Date().toISOString();
      const settlementEntry: LedgerEntry = {
        id: makeEntityId('led'),
        company_id: company.id,
        financial_year_id: activeFy.id,
        pay_cycle_id: cycle.id,
        employee_id: emp.id,
        entry_kind: 'settlement',
        deduction_priority: null,
        direction: 'debit',
        amount_minor: totalMinor.toString(10),
        currency_code: company.base_currency_code,
        exchange_rate_e6: cycle.exchange_rate_e6,
        effective_date: now.slice(0, 10),
        reverses_entry_id: null,
        is_deleted: 0,
        reason: `Split payout (${parsedSplits.map((s) => s.method).join(' + ')})`,
        created_by: workspace.users[0]?.id ?? 'usr-owner',
        created_at: now,
        updated_at: now,
      };
      const splits: PayoutSplit[] = parsedSplits.map((s) => ({
        id: makeEntityId('spl'),
        ledger_entry_id: settlementEntry.id,
        method: s.method,
        amount_minor: s.amountMinor.toString(10),
        reference_id: s.reference,
        paid_at: now,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      }));
      await adapter.ledgerEntries.upsert(settlementEntry);
      await adapter.payoutSplits.upsertMany(splits);
      await adapter.auditLog.append({
        id: makeEntityId('aud'),
        company_id: company.id,
        user_id: workspace.users[0]?.id ?? 'usr-owner',
        timestamp: now,
        entity_type: 'ledger_entries',
        entity_id: settlementEntry.id,
        action: activeFy.is_current === 0 ? 'past_fy_edit' : 'create',
        field_name: 'settlement',
        old_value: null,
        new_value: settlementEntry.amount_minor,
        reason: settlementEntry.reason,
        is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      });
      setSettleEmp(null);
      setFeedback(`Recorded split payout of ${fmt(totalMinor)} for ${emp.full_name}.`);
      await onRefresh();
    };

    await guardAndCommit(emp.id, -totalMinor, 'Split payout settlement', commit);
  };

  const handleReverseEntry = async (entry: LedgerEntry) => {
    const commit = async () => {
      const adapter = getStorageAdapter();
      const now = new Date().toISOString();
      const reversal: LedgerEntry = {
        id: makeEntityId('led'),
        company_id: company.id,
        financial_year_id: entry.financial_year_id,
        pay_cycle_id: entry.pay_cycle_id,
        employee_id: entry.employee_id,
        entry_kind: 'reversal',
        deduction_priority: null,
        direction: entry.direction === 'debit' ? 'credit' : 'debit',
        amount_minor: entry.amount_minor,
        currency_code: entry.currency_code,
        exchange_rate_e6: entry.exchange_rate_e6,
        effective_date: now.slice(0, 10),
        reverses_entry_id: entry.id,
        is_deleted: 0,
        reason: `Linked reversal of ${entry.entry_kind} (${entry.id.slice(0, 12)})`,
        created_by: workspace.users[0]?.id ?? 'usr-owner',
        created_at: now,
        updated_at: now,
      };
      await adapter.ledgerEntries.upsert(reversal);
      await adapter.auditLog.append({
        id: makeEntityId('aud'),
        company_id: company.id,
        user_id: workspace.users[0]?.id ?? 'usr-owner',
        timestamp: now,
        entity_type: 'ledger_entries',
        entity_id: reversal.id,
        action: 'reverse',
        field_name: 'reverses_entry_id',
        old_value: entry.id,
        new_value: reversal.id,
        reason: reversal.reason,
        is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      });
      setFeedback('Created linked reversal entry (original settled row preserved).');
      await onRefresh();
    };

    const delta =
      entry.direction === 'debit'
        ? deserializeMinor(entry.amount_minor)
        : -deserializeMinor(entry.amount_minor);
    await guardAndCommit(entry.employee_id, delta, `Reversal of ${entry.entry_kind}`, commit);
  };

  const filteredReportSummaries = useMemo(() => {
    if (reportDeptFilter === 'all') return employeeSummaries;
    return employeeSummaries.filter((s) => s.employee.role_id === reportDeptFilter);
  }, [employeeSummaries, reportDeptFilter]);

  const handleExportWageRegisterCsv = () => {
    const rows = filteredReportSummaries.map((s) => {
      const empLedger = workspace.ledgerEntries.filter(
        (l) =>
          l.financial_year_id === activeFy.id &&
          l.employee_id === s.employee.id &&
          l.effective_date >= cycleStart &&
          l.effective_date <= cycleEnd,
      );
      const advancesMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'advance')
          .map((l) => deserializeMinor(l.amount_minor)),
      );
      const loanEmiMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'deduction_loan_emi')
          .map((l) => deserializeMinor(l.amount_minor)),
      );
      return {
        employeeCode: s.employee.employee_code,
        employeeName: s.employee.full_name,
        department: roleMap.get(s.employee.role_id) ?? 'Staff',
        workMode: s.employee.work_mode,
        grossFormatted: fmt(s.result.grossEarningsMinor),
        otFormatted: fmt(s.result.overtimeEarningsMinor),
        bonusFormatted: fmt(s.result.bonusesAndAllowancesMinor),
        advancesFormatted: fmt(advancesMinor),
        loanEmiFormatted: fmt(loanEmiMinor),
        netPayableFormatted: fmt(s.result.netPayableMinor),
        paidFormatted: fmt(s.settledTotalMinor),
        closingBalanceFormatted: fmt(s.netRemainingDueMinor),
      };
    });
    downloadTextFile(
      `saltrack-wage-register-${activeFy.label.replace(/\s+/g, '-')}.csv`,
      `\uFEFF${buildWageRegisterCsv({ rows, includeDisclaimer: true })}`,
      'text/csv;charset=utf-8',
    );
  };

  const handleExportMusterRollCsv = () => {
    const dates: string[] = [];
    const startMs = Date.parse(`${cycleStart}T00:00:00Z`);
    const endMs = Date.parse(`${cycleEnd}T00:00:00Z`);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs <= endMs) {
      const maxDays = 62;
      for (let d = startMs, i = 0; d <= endMs && i < maxDays; d += 86_400_000, i += 1) {
        dates.push(new Date(d).toISOString().slice(0, 10));
      }
    }
    const employees = filteredReportSummaries.map((s) => {
      const days: Record<string, MusterStatus> = {};
      for (const wl of workspace.workLogs) {
        if (wl.employee_id !== s.employee.id) continue;
        if (wl.work_date < cycleStart || wl.work_date > cycleEnd) continue;
        if (wl.entry_type === 'overtime') days[wl.work_date] = 'OT';
        else if (!days[wl.work_date]) days[wl.work_date] = 'P';
      }
      return {
        employeeCode: s.employee.employee_code,
        employeeName: s.employee.full_name,
        department: roleMap.get(s.employee.role_id) ?? 'Staff',
        days,
      };
    });
    downloadTextFile(
      `saltrack-muster-roll-${cycleStart}-to-${cycleEnd}.csv`,
      `\uFEFF${buildMusterRollCsv({ dates, employees, includeDisclaimer: true })}`,
      'text/csv;charset=utf-8',
    );
  };

  const handleExportAdvanceReportCsv = () => {
    const rows = filteredReportSummaries.map((s) => {
      const empLedger = workspace.ledgerEntries.filter(
        (l) =>
          l.financial_year_id === activeFy.id &&
          l.employee_id === s.employee.id &&
          l.effective_date >= cycleStart &&
          l.effective_date <= cycleEnd,
      );
      const advancesMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'advance')
          .map((l) => deserializeMinor(l.amount_minor)),
      );
      const loanEmisMinor = sumMinor(
        empLedger
          .filter((l) => l.entry_kind === 'deduction_loan_emi')
          .map((l) => deserializeMinor(l.amount_minor)),
      );
      const totalIssued = advancesMinor + loanEmisMinor;
      const recovered = s.result.totalRecoveredDeductionsMinor;
      const outstanding = totalIssued > recovered ? totalIssued - recovered : 0n;
      return {
        employeeCode: s.employee.employee_code,
        employeeName: s.employee.full_name,
        department: roleMap.get(s.employee.role_id) ?? 'Staff',
        advancesFormatted: fmt(advancesMinor),
        loanEmisFormatted: fmt(loanEmisMinor),
        recoveredFormatted: fmt(recovered),
        outstandingFormatted: fmt(outstanding),
      };
    });
    downloadTextFile(
      `saltrack-advance-report-${activeFy.label.replace(/\s+/g, '-')}.csv`,
      `\uFEFF${buildAdvanceOutstandingCsv({ rows, includeDisclaimer: true })}`,
      'text/csv;charset=utf-8',
    );
  };

  const fyLedgerRows = useMemo(
    () => workspace.ledgerEntries.filter((l) => l.financial_year_id === activeFy.id),
    [workspace.ledgerEntries, activeFy.id],
  );

  const paginatedLedgerRows = useMemo(() => {
    const start = (ledgerPage - 1) * LEDGER_PAGE_SIZE;
    return fyLedgerRows.slice(start, start + LEDGER_PAGE_SIZE);
  }, [fyLedgerRows, ledgerPage]);

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Pay cycle type"
            value={cycleType}
            onChange={(e) => setCycleType(e.target.value as PayCycleType)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium capitalize"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            {CYCLE_TYPES.map((c) => (
              <option key={c} value={c}>
                Cycle: {c.replace('_', '-')}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Cycle start date"
            value={cycleStart}
            onChange={(e) => setCycleStart(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            aria-label="Cycle end date"
            value={cycleEnd}
            onChange={(e) => setCycleEnd(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          />
          <select
            aria-label="Payslip print layout"
            value={printLayout}
            onChange={(e) => setPrintLayout(e.target.value as PayslipLayout)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <option value="a4">Print: A4</option>
            <option value="a5">Print: A5</option>
            <option value="thermal-80mm">Print: 80mm Thermal</option>
          </select>
          <select
            aria-label="Ledger currency display mode"
            value={fxMode}
            onChange={(e) => setFxMode(e.target.value as ConsolidationMode)}
            className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <option value="consolidated">Consolidated ({company.base_currency_code})</option>
            <option value="native">Native Currency</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAdvOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <HandCoins className="h-3.5 w-3.5" /> Record Advance / EMI
          </button>
          <button
            type="button"
            onClick={() => useAppStore.getState().setActiveRoute('advances')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            Advances &amp; Loans →
          </button>
          <button
            type="button"
            onClick={handleExportWageRegisterCsv}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export Wage CSV
          </button>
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

      {/* Reports & Exports Card */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wide">Reports &amp; Excel-Compatible Exports</h2>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Date range: {cycleStart} → {cycleEnd} · Recordkeeping exports only (not certified tax/statutory filings).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Export department filter"
            value={reportDeptFilter}
            onChange={(e) => setReportDeptFilter(e.target.value)}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="all">All Departments</option>
            {workspace.rolesPermissions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExportMusterRollCsv}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Muster Roll CSV
          </button>
          <button
            type="button"
            onClick={handleExportWageRegisterCsv}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Wage Register CSV
          </button>
          <button
            type="button"
            onClick={handleExportAdvanceReportCsv}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Advance / Loan CSV
          </button>
        </div>
      </section>

      {/* Pay Cycle Summary Table */}
      <section
        className="rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="border-b px-4 py-3" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-sm font-bold">
            Payroll Calculation Summary ({activeFy.label} · {cycleType.replace('_', '-')})
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Formula: Opening Balance + Gross + OT/Bonus/Allowances − Deductions (Statutory → EMI → Advance → Fine) = Net Payable
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-semibold">Employee</th>
                <th className="px-3 py-2 text-right font-semibold">Gross</th>
                <th className="px-3 py-2 text-right font-semibold">Bonus/Allow.</th>
                <th className="px-3 py-2 text-right font-semibold">Deductions</th>
                <th className="px-3 py-2 text-right font-semibold">Net Payable</th>
                <th className="px-3 py-2 text-right font-semibold">Paid</th>
                <th className="px-3 py-2 text-right font-semibold">Due</th>
                <th className="px-3 py-2 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {employeeSummaries.map((s) => {
                const waUrl = buildWhatsAppUrl(s.employee.phone, waTemplate, {
                  name: s.employee.full_name,
                  cycle: `${activeFy.label} (${formatDate(cycleStart, company.date_format)} - ${formatDate(cycleEnd, company.date_format)})`,
                  gross: fmt(s.result.grossEarningsMinor),
                  advances: fmt(s.result.totalRecoveredDeductionsMinor),
                  net_due: fmt(s.netRemainingDueMinor),
                  balance: fmt(s.result.unrecoveredCarryForwardMinor),
                });
                return (
                  <tr key={s.employee.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold">{s.employee.full_name}</div>
                      <div style={{ color: 'var(--text-secondary)' }}>
                        {s.employee.employee_code} · {s.employee.work_mode}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {fmt(s.result.grossEarningsMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {fmt(s.result.bonusesAndAllowancesMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {fmt(s.result.totalRecoveredDeductionsMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                      {fmt(s.result.netPayableMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {fmt(s.settledTotalMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                      {fmt(s.netRemainingDueMinor)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSettleEmp(s.employee);
                            setSplitRows([
                              { id: 'sp-1', method: 'cash', amount: '', reference: '' },
                              { id: 'sp-2', method: 'upi', amount: '', reference: '' },
                            ]);
                          }}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold"
                          style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                        >
                          <Wallet className="h-3 w-3" /> Settle
                        </button>
                        <button
                          type="button"
                          title={`Preview & Print ${printLayout} payslip`}
                          onClick={() =>
                            setPreviewState({
                              phone: s.employee.phone,
                              waVars: {
                                name: s.employee.full_name,
                                cycle: `${activeFy.label} (${formatDate(cycleStart, company.date_format)} - ${formatDate(cycleEnd, company.date_format)})`,
                                gross: fmt(s.result.grossEarningsMinor),
                                advances: fmt(s.result.totalRecoveredDeductionsMinor),
                                net_due: fmt(s.netRemainingDueMinor),
                                balance: fmt(s.result.unrecoveredCarryForwardMinor),
                              },
                              data: {
                                companyName: company.name,
                                employeeCode: s.employee.employee_code,
                                employeeName: s.employee.full_name,
                                roleName: roleMap.get(s.employee.role_id) ?? 'Staff',
                                cycleLabel: `${cycleType} (${formatDate(cycleStart, company.date_format)} – ${formatDate(cycleEnd, company.date_format)})`,
                                fiscalYearLabel: activeFy.label,
                                generatedAt: formatDate(new Date().toISOString(), company.date_format),
                                lines: [
                                  { label: 'Gross Earnings', amount: fmt(s.result.grossEarningsMinor), kind: 'earning' },
                                  { label: 'Bonuses & Allowances', amount: fmt(s.result.bonusesAndAllowancesMinor), kind: 'earning' },
                                  { label: 'Opening Balance Rollover', amount: fmt(s.result.openingBalanceRolloverMinor), kind: 'earning' },
                                  { label: 'Recovered Deductions / Advances', amount: `-${fmt(s.result.totalRecoveredDeductionsMinor)}`, kind: 'deduction' },
                                  { label: 'Already Paid (Settlements)', amount: `-${fmt(s.settledTotalMinor)}`, kind: 'summary' },
                                ],
                                netPayable: fmt(s.netRemainingDueMinor),
                                carryForward: fmt(s.result.unrecoveredCarryForwardMinor),
                              },
                            })
                          }
                          className="rounded border p-1"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Share via WhatsApp (wa.me)"
                          className="rounded border p-1"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination
          totalItems={fyLedgerRows.length}
          pageSize={LEDGER_PAGE_SIZE}
          currentPage={ledgerPage}
          onPageChange={setLedgerPage}
        />
      </section>

      {/* Immutable Ledger Entries & Linked Reversals */}
      <section
        className="rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="border-b px-4 py-3" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-sm font-bold">Ledger Entries ({activeFy.label}) — Zero Hard-Deletes</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-4 py-2 font-semibold">Date</th>
                <th className="px-4 py-2 font-semibold">Employee</th>
                <th className="px-4 py-2 font-semibold">Kind</th>
                <th className="px-4 py-2 font-semibold">Direction</th>
                <th className="px-4 py-2 text-right font-semibold">Amount</th>
                <th className="px-4 py-2 font-semibold">Reason</th>
                <th className="px-4 py-2 text-right font-semibold">Reversal</th>
              </tr>
            </thead>
            <tbody>
              {paginatedLedgerRows.map((entry) => (
                <tr
                  key={entry.id}
                  onClick={() => {
                    if (window.getSelection()?.toString().trim()) return;
                    const emp = empMap.get(entry.employee_id);
                    const bal = computeEmployeeLiveBalance(workspace, entry.employee_id, activeFy.id);
                    setDetailData({
                      id: entry.id,
                      kindLabel: `Ledger (${entry.entry_kind})`,
                      employeeName: emp?.full_name ?? entry.employee_id,
                      employeeCode: emp?.employee_code ?? '',
                      date: formatDate(entry.effective_date, company.date_format),
                      status: entry.entry_kind === 'reversal' ? 'reversed' : 'approved',
                      amountFormatted:
                        fxMode === 'consolidated'
                          ? fmt(
                              convertToBaseMinor({
                                amountMinor: deserializeMinor(entry.amount_minor),
                                currencyCode: entry.currency_code,
                                baseCurrencyCode: company.base_currency_code,
                                lockedExchangeRateE6: entry.exchange_rate_e6,
                              }),
                              company.base_currency_code,
                            )
                          : fmt(deserializeMinor(entry.amount_minor), entry.currency_code),
                      notes: entry.reason ?? '',
                      updatedAt: entry.updated_at,
                      metadataRows: [
                        { label: 'Entry Kind', value: entry.entry_kind },
                        { label: 'Direction', value: entry.direction.toUpperCase() },
                        { label: 'Locked FX Rate (e6)', value: entry.exchange_rate_e6 },
                        { label: 'Reverses Entry ID', value: entry.reverses_entry_id ?? '—' },
                        { label: 'Employee Total Paid (FY)', value: fmt(bal.totalPaidMinor) },
                        { label: 'Employee Net Balance', value: fmt(bal.netDueMinor) },
                      ],
                      canReverse: entry.entry_kind !== 'reversal',
                      onReverse: async () => handleReverseEntry(entry),
                    });
                  }}
                  className="cursor-pointer border-t transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  <td className="px-4 py-2 font-mono">{formatDate(entry.effective_date, company.date_format)}</td>
                  <td className="px-4 py-2 font-medium">{empMap.get(entry.employee_id)?.full_name ?? entry.employee_id}</td>
                  <td className="px-4 py-2">{entry.entry_kind}</td>
                  <td className="px-4 py-2 uppercase">{entry.direction}</td>
                  <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                    {fxMode === 'consolidated'
                      ? fmt(
                          convertToBaseMinor({
                            amountMinor: deserializeMinor(entry.amount_minor),
                            currencyCode: entry.currency_code,
                            baseCurrencyCode: company.base_currency_code,
                            lockedExchangeRateE6: entry.exchange_rate_e6,
                          }),
                          company.base_currency_code,
                        )
                      : fmt(deserializeMinor(entry.amount_minor), entry.currency_code)}
                  </td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>
                    {entry.reason ?? '—'}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {entry.entry_kind !== 'reversal' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReverseEntry(entry);
                        }}
                        className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        <RotateCcw className="h-3 w-3" /> Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {fyLedgerRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No ledger entries recorded in {activeFy.label} yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          totalItems={fyLedgerRows.length}
          pageSize={LEDGER_PAGE_SIZE}
          currentPage={ledgerPage}
          onPageChange={setLedgerPage}
        />
      </section>

      {/* Advance / Loan Modal */}
      {advOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleRecordAdvance}
            className="w-full max-w-md rounded-xl border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Record Advance / Loan EMI / Fine</h2>
              <button type="button" onClick={() => setAdvOpen(false)} aria-label="Close modal">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <div>
                <label className="text-xs font-semibold">Employee</label>
                <select
                  value={advEmpId || workspace.employees[0]?.id || ''}
                  onChange={(e) => setAdvEmpId(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  {workspace.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Deduction Type (Priority Order)</label>
                <select
                  value={advKind}
                  onChange={(e) =>
                    setAdvKind(e.target.value as 'advance' | 'deduction_loan_emi' | 'deduction_fine')
                  }
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  <option value="deduction_loan_emi">Loan EMI (Priority 2)</option>
                  <option value="advance">Mid-Cycle Cash/Bank Advance (Priority 3)</option>
                  <option value="deduction_fine">Fine / Adjustment (Priority 4)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Amount ({company.base_currency_code})</label>
                <input
                  type="text"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-2 font-mono tabular-nums"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Reason / Reference</label>
                <input
                  type="text"
                  value={advReason}
                  onChange={(e) => setAdvReason(e.target.value)}
                  placeholder="Installment 1 of 4 / Cash voucher #12"
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdvOpen(false)}
                className="rounded-lg border px-4 py-2 text-sm"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Save Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Split Payout Settlement Modal */}
      {settleEmp && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleConfirmSplitPayout}
            className="w-full max-w-lg rounded-xl border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Split Payout — {settleEmp.full_name}</h2>
              <button type="button" onClick={() => setSettleEmp(null)} aria-label="Close modal">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Combine multiple payment methods (e.g., partial Cash + partial UPI/Bank with UTR reference).
            </p>
            <div className="mt-4 space-y-2">
              {splitRows.map((row, idx) => (
                <div key={row.id} className="grid grid-cols-3 gap-2">
                  <select
                    value={row.method}
                    onChange={(e) => {
                      const next = [...splitRows];
                      next[idx] = { ...row, method: e.target.value as PayoutMethod };
                      setSplitRows(next);
                    }}
                    className="rounded-md border px-2 py-1.5 text-xs"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Amount"
                    value={row.amount}
                    onChange={(e) => {
                      const next = [...splitRows];
                      next[idx] = { ...row, amount: e.target.value };
                      setSplitRows(next);
                    }}
                    className="rounded-md border px-2 py-1.5 font-mono text-xs tabular-nums"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  />
                  <input
                    type="text"
                    placeholder="UTR / Ref ID"
                    value={row.reference}
                    onChange={(e) => {
                      const next = [...splitRows];
                      next[idx] = { ...row, reference: e.target.value };
                      setSplitRows(next);
                    }}
                    className="rounded-md border px-2 py-1.5 text-xs"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleEmp(null)}
                className="rounded-lg border px-4 py-2 text-sm"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                Confirm Split Settlement
              </button>
            </div>
          </form>
        </div>
      )}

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

      {previewState !== null && (
        <Suspense fallback={null}>
          <PayslipPreviewModal
            open={previewState !== null}
            onClose={() => setPreviewState(null)}
            data={previewState.data}
            phone={previewState.phone}
            initialLayout={printLayout}
            waTemplate={waTemplate}
            waVars={previewState.waVars}
          />
        </Suspense>
      )}

      <TransactionDetailScreen detail={detailData} onClose={() => setDetailData(null)} />
    </div>
  );
}
