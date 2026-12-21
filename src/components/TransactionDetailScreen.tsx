import { useEffect } from 'react';
import { ArrowLeft, Printer, RotateCcw } from 'lucide-react';
import { StatusBadge, resolveApprovalTone } from './StatusBadge';
import { formatLocalTimestamp } from '../lib/timestamp';
import { useAppStore } from '../store/useAppStore';

export interface TransactionDetailData {
  id: string;
  kindLabel: string;
  employeeName: string;
  employeeCode: string;
  date: string;
  status: string;
  amountFormatted: string;
  notes: string;
  updatedAt: string;
  metadataRows: readonly { label: string; value: string }[];
  canReverse?: boolean;
  onReverse?: () => Promise<void>;
}

interface TransactionDetailScreenProps {
  detail: TransactionDetailData | null;
  onClose: () => void;
}

export function TransactionDetailScreen({ detail, onClose }: TransactionDetailScreenProps) {
  useEffect(() => {
    if (!detail) return;
    useAppStore.getState().setBackInterceptor(() => {
      onClose();
      return true;
    });
    return () => {
      useAppStore.getState().setBackInterceptor(null);
    };
  }, [detail, onClose]);

  if (!detail) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${detail.kindLabel} detail`}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      <header
        className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div>
            <h2 className="text-base font-bold">{detail.kindLabel} Detail</h2>
            <p className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              ID: {detail.id}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
          {detail.canReverse && detail.onReverse && (
            <button
              type="button"
              onClick={async () => {
                await detail.onReverse!();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: '#f43f5e', color: '#be123c', backgroundColor: '#ffe4e6' }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reverse Entry
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl space-y-5 p-5">
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {detail.employeeCode}
              </div>
              <h3 className="text-xl font-extrabold">{detail.employeeName}</h3>
              <p className="mt-1 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                Date: {detail.date} · Updated: {formatLocalTimestamp(detail.updatedAt)}
              </p>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-extrabold tabular-nums">
                {detail.amountFormatted}
              </div>
              <div className="mt-1.5">
                <StatusBadge label={detail.status} tone={resolveApprovalTone(detail.status)} />
              </div>
            </div>
          </div>

          <dl className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-2" style={{ borderColor: 'var(--border-color)' }}>
            {detail.metadataRows.map((row) => (
              <div
                key={row.label}
                className="rounded-lg border p-3 text-xs"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <dt className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {row.label}
                </dt>
                <dd className="mt-0.5 font-mono font-bold tabular-nums">{row.value}</dd>
              </div>
            ))}
          </dl>

          <div
            className="mt-4 rounded-lg border p-3 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Notes / Reason</div>
            <p className="mt-1">{detail.notes || '—'}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
