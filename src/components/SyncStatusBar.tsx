import { useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, X } from 'lucide-react';
import type { RolePermissions } from '../core/types';
import type { ConflictItem } from '../sync/conflictResolver';

export type SyncPillStatus = 'offline' | 'synced' | 'pending' | 'conflict' | 'error';

interface SyncStatusBarProps {
  status: SyncPillStatus;
  pendingCount: number;
  conflicts: readonly ConflictItem[];
  activeRole: RolePermissions | null;
  onResolveConflict: (conflictId: string, decision: 'keep_local' | 'accept_remote') => void;
}

export function SyncStatusBar({
  status,
  pendingCount,
  conflicts,
  activeRole,
  onResolveConflict,
}: SyncStatusBarProps) {
  const [modalOpen, setModalOpen] = useState(false);

  const canResolve =
    activeRole?.name === 'Owner' ||
    activeRole?.name === 'Manager' ||
    activeRole?.can_manage_users === 1;

  const pill = (() => {
    switch (status) {
      case 'synced':
        return { label: 'Synced', icon: CheckCircle2, bg: 'var(--accent-soft)', color: 'var(--text-primary)', border: 'var(--accent)' };
      case 'pending':
        return { label: `Pending (${pendingCount})`, icon: RefreshCw, bg: 'var(--bg-subtle)', color: 'var(--text-primary)', border: 'var(--border-color)' };
      case 'conflict':
        return { label: `Conflict (${conflicts.length})`, icon: AlertTriangle, bg: 'var(--warning-bg)', color: 'var(--warning-text)', border: 'var(--warning-border)' };
      case 'error':
        return { label: 'Sync Error', icon: AlertTriangle, bg: 'var(--warning-bg)', color: 'var(--warning-text)', border: 'var(--warning-border)' };
      case 'offline':
      default:
        return { label: 'Offline Only', icon: CloudOff, bg: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: 'var(--border-color)' };
    }
  })();

  const Icon = pill.icon;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (conflicts.length > 0) setModalOpen(true);
        }}
        title={conflicts.length > 0 ? 'Click to review sync conflicts' : `Sync status: ${pill.label}`}
        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
        style={{ backgroundColor: pill.bg, color: pill.color, borderColor: pill.border }}
      >
        <Icon className="h-3 w-3" />
        <span>{pill.label}</span>
      </button>

      {modalOpen && conflicts.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sync Conflict Review"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--warning-border)', color: 'var(--text-primary)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">Sync Conflict Review ({conflicts.length})</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Financial tables require explicit review (Owner / Manager). No concurrent money edit is overwritten silently.
                </p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 max-h-96 space-y-3 overflow-y-auto">
              {conflicts.map((conflict) => (
                <div
                  key={conflict.id}
                  className="rounded-lg border p-3 text-xs"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold">
                      {conflict.tableName} · {conflict.recordId}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Local: {conflict.clientUpdatedAt} | Remote: {conflict.remoteUpdatedAt}
                    </span>
                  </div>

                  <table className="mt-2 w-full text-left font-mono text-[11px]">
                    <thead>
                      <tr style={{ color: 'var(--text-secondary)' }}>
                        <th className="py-1">Field</th>
                        <th className="py-1">Local Version</th>
                        <th className="py-1">Remote Version</th>
                      </tr>
                    </thead>
                    <tbody>
                      {conflict.diffs.map((d) => (
                        <tr key={d.field} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                          <td className="py-1 font-semibold">{d.field}</td>
                          <td className="py-1">{d.localValue}</td>
                          <td className="py-1 font-bold" style={{ color: 'var(--accent)' }}>
                            {d.remoteValue}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={!canResolve}
                      onClick={() => onResolveConflict(conflict.id, 'keep_local')}
                      className="rounded border px-3 py-1 font-semibold disabled:opacity-50"
                      style={{ borderColor: 'var(--border-color)' }}
                    >
                      Keep Local
                    </button>
                    <button
                      type="button"
                      disabled={!canResolve}
                      onClick={() => onResolveConflict(conflict.id, 'accept_remote')}
                      className="rounded px-3 py-1 font-semibold disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      Accept Remote
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border px-4 py-1.5 text-xs font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
