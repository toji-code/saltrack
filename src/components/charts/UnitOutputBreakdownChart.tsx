import { useState } from 'react';
import { findMaxBigInt, ratioPercent } from './chartScale';

export interface UnitBreakdownBarItem {
  unitId: string;
  label: string;
  code: string;
  qtyScaled: bigint;
  qtyFormatted: string;
  earnedMinor: bigint;
  earnedFormatted: string;
}

interface UnitOutputBreakdownChartProps {
  items: readonly UnitBreakdownBarItem[];
}

export function UnitOutputBreakdownChart({ items }: UnitOutputBreakdownChartProps) {
  const [metric, setMetric] = useState<'earned' | 'qty'>('earned');

  const sorted = [...items]
    .sort((a, b) => {
      if (metric === 'earned') {
        return b.earnedMinor > a.earnedMinor ? 1 : b.earnedMinor < a.earnedMinor ? -1 : 0;
      }
      return b.qtyScaled > a.qtyScaled ? 1 : b.qtyScaled < a.qtyScaled ? -1 : 0;
    })
    .slice(0, 6);

  const maxValue = findMaxBigInt(
    sorted.map((item) => (metric === 'earned' ? item.earnedMinor : item.qtyScaled)),
  );

  return (
    <section
      className="flex flex-col rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      aria-label="Unit output breakdown chart"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">Unit Breakdown</h3>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Top units by {metric === 'earned' ? 'earned value' : 'output quantity'}
          </p>
        </div>
        <div
          className="inline-flex rounded-md border p-0.5 text-[11px]"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setMetric('earned')}
            className="rounded px-2 py-0.5 font-semibold"
            style={{
              backgroundColor: metric === 'earned' ? 'var(--bg-surface)' : 'transparent',
              color: metric === 'earned' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            Earned
          </button>
          <button
            type="button"
            onClick={() => setMetric('qty')}
            className="rounded px-2 py-0.5 font-semibold"
            style={{
              backgroundColor: metric === 'qty' ? 'var(--bg-surface)' : 'transparent',
              color: metric === 'qty' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            Qty
          </button>
        </div>
      </div>

      {sorted.length === 0 || maxValue === 0n ? (
        <div
          className="flex h-[180px] items-center justify-center rounded-lg border border-dashed text-xs"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
        >
          No unit output logged in this range.
        </div>
      ) : (
        <ul className="space-y-3" role="list">
          {sorted.map((item) => {
            const val = metric === 'earned' ? item.earnedMinor : item.qtyScaled;
            const widthPct = ratioPercent(val, maxValue);
            const displayLabel =
              metric === 'earned' ? item.earnedFormatted : `${item.qtyFormatted} ${item.code}`;

            return (
              <li
                key={item.unitId}
                tabIndex={0}
                className="rounded-md outline-none focus:ring-2"
                aria-label={`${item.label}: ${item.earnedFormatted}, ${item.qtyFormatted} ${item.code}`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold">{item.label}</span>
                  <span className="shrink-0 font-mono font-bold tabular-nums">{displayLabel}</span>
                </div>
                <div
                  className="h-3 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: metric === 'earned' ? 'var(--accent)' : '#2563eb',
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
