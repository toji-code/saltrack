import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { FyRolloverPreviewDiff } from '../core/fyRollover';
import { formatCurrency, type NumberLocale } from '../core/money';

interface FyImpactPreviewModalProps {
  diff: FyRolloverPreviewDiff | null;
  currencyCode: string;
  currencyScale: number;
  numberLocale: NumberLocale;
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
}

export function FyImpactPreviewModal({
  diff,
  currencyCode,
  currencyScale,
  numberLocale,
  onCancel,
  onConfirm,
  busy = false,
}: FyImpactPreviewModalProps) {
  if (!diff) return null;

  const fmt = (amount: bigint) =>
    formatCurrency(amount, currencyCode, { scale: currencyScale, locale: numberLocale });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fy-impact-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        className="w-full max-w-2xl rounded-xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--warning-border)',
          color: 'var(--text-primary)',
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="rounded-lg p-2"
            style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-text)' }}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2 id="fy-impact-title" className="text-base font-bold">
              Past Fiscal Year Impact Preview
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Editing <strong>{diff.editedFiscalYearLabel}</strong> will recalculate forward opening
              balances in <strong>{diff.targetNextFiscalYearLabel}</strong> inside an atomic
              transaction and record an immutable audit log entry.
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
          <table className="w-full text-left text-sm">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-semibold">Employee</th>
                <th className="px-3 py-2 font-semibold">Old Opening</th>
                <th className="px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">New Opening</th>
                <th className="px-3 py-2 text-right font-semibold">Delta</th>
              </tr>
            </thead>
            <tbody>
              {diff.impactedEmployees.map((emp) => (
                <tr key={emp.employeeId} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{emp.employeeName}</div>
                    {emp.reason && (
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {emp.reason}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">{fmt(emp.oldOpeningBalanceMinor)}</td>
                  <td className="px-2 py-2">
                    <ArrowRight className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold tabular-nums">
                    {fmt(emp.newOpeningBalanceMinor)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                    {emp.deltaMinor >= 0n ? '+' : ''}
                    {fmt(emp.deltaMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border px-4 py-2 text-sm font-medium"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {busy ? 'Committing...' : 'Confirm & Update Rollover'}
          </button>
        </div>
      </div>
    </div>
  );
}
