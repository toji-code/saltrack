import { AlertTriangle, Clock } from 'lucide-react';
import type { ClockSkewStatus } from '../security/clockSkew';

interface ClockSkewModalProps {
  status: ClockSkewStatus | null;
  onClose: () => void;
}

export function ClockSkewModal({ status, onClose }: ClockSkewModalProps) {
  if (!status || !status.isSkewed) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="clock-skew-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        className="w-full max-w-md rounded-xl border-2 p-6 shadow-xl"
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
            <h2 id="clock-skew-title" className="text-base font-bold">
              System Clock Skew Detected
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              {status.message}
            </p>
          </div>
        </div>

        <dl
          className="mt-4 space-y-1.5 rounded-lg border p-3 text-xs font-mono"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <Clock className="h-3.5 w-3.5" /> Device Clock
            </dt>
            <dd>{status.currentDeviceAt}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt style={{ color: 'var(--text-secondary)' }}>Latest Recorded</dt>
            <dd>{status.latestStoredAt ?? 'None'}</dd>
          </div>
        </dl>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Acknowledge &amp; Fix Clock
          </button>
        </div>
      </div>
    </div>
  );
}
