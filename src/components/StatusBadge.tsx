import { AlertCircle, CheckCircle2, Clock, MinusCircle, XCircle } from 'lucide-react';

export type StatusTone = 'emerald' | 'amber' | 'rose' | 'neutral';

interface StatusBadgeProps {
  label: string;
  tone: StatusTone;
  icon?: 'check' | 'clock' | 'alert' | 'x' | 'minus' | 'none';
  className?: string;
}

const TONE_STYLES: Record<StatusTone, { bg: string; color: string; border: string }> = {
  emerald: { bg: '#dcfce7', color: '#166534', border: '#86efac' },
  amber: { bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  rose: { bg: '#ffe4e6', color: '#9f1239', border: '#fda4af' },
  neutral: { bg: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: 'var(--border-color)' },
};

/** Maps semantic payroll balance or approval status strings to consistent tones. */
export function resolveBalanceTone(balanceMinor: bigint): StatusTone {
  if (balanceMinor === 0n) return 'emerald';
  if (balanceMinor > 0n) return 'amber';
  return 'rose';
}

export function resolveApprovalTone(status: string): StatusTone {
  if (status === 'approved' || status === 'settled' || status === 'active' || status === 'synced') {
    return 'emerald';
  }
  if (status === 'pending' || status === 'partial' || status === 'in_progress') {
    return 'amber';
  }
  if (status === 'rejected' || status === 'overdue' || status === 'unpaid' || status === 'conflict') {
    return 'rose';
  }
  return 'neutral';
}

export function StatusBadge({ label, tone, icon = 'none', className = '' }: StatusBadgeProps) {
  const palette = TONE_STYLES[tone];
  const Icon =
    icon === 'check'
      ? CheckCircle2
      : icon === 'clock'
        ? Clock
        : icon === 'alert'
          ? AlertCircle
          : icon === 'x'
            ? XCircle
            : icon === 'minus'
              ? MinusCircle
              : null;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${className}`}
      style={{
        backgroundColor: palette.bg,
        color: palette.color,
        borderColor: palette.border,
      }}
    >
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0 select-none" />}
      <span>{label}</span>
    </span>
  );
}
