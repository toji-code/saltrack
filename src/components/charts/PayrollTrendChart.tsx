import { useState } from 'react';
import { findMaxBigInt, ratioPercent } from './chartScale';

export interface PayrollTrendPoint {
  label: string;
  grossMinor: bigint;
  paidMinor: bigint;
  advancesMinor: bigint;
  pendingMinor?: bigint;
  grossFormatted: string;
  paidFormatted: string;
  advancesFormatted: string;
  pendingFormatted?: string;
}

interface PayrollTrendChartProps {
  points: readonly PayrollTrendPoint[];
  granularityLabel?: string;
}

const CHART_HEIGHT = 200;
const BASELINE_Y = 170;
const PLOT_TOP_Y = 16;
const PLOT_HEIGHT = BASELINE_Y - PLOT_TOP_Y;

export function PayrollTrendChart({ points, granularityLabel = 'Period' }: PayrollTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  // Stacked total per column (strictly bigint)
  const stackedTotals = points.map((p) => {
    const netOut = p.paidMinor > 0n ? p.paidMinor : p.grossMinor;
    const adv = p.advancesMinor > 0n ? p.advancesMinor : 0n;
    const pend = (p.pendingMinor ?? 0n) > 0n ? p.pendingMinor ?? 0n : 0n;
    return netOut + adv + pend;
  });

  const maxTotal = findMaxBigInt(stackedTotals);
  const activePoint = activeIndex !== null ? points[activeIndex] ?? null : null;

  return (
    <section
      className="relative flex flex-col rounded-xl border p-5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      aria-label="Payroll cost and output trend chart"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">Cost &amp; Output Trend</h3>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Stacked breakdown across {granularityLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--accent)' }} />
            Net Pay / Output
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: '#d97706' }} />
            Advances / Deductions
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: '#64748b' }} />
            Pending / Rollover
          </span>
        </div>
      </div>

      {points.length === 0 || maxTotal === 0n ? (
        <div
          className="flex h-[200px] items-center justify-center rounded-lg border border-dashed text-xs"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
        >
          No payroll trend data in this date range.
        </div>
      ) : (
        <>
          <div className="w-full overflow-x-auto">
            <svg
              role="img"
              aria-label="Stacked column chart comparing net output, advances, and pending rollover"
              viewBox={`0 0 ${Math.max(380, points.length * 72)} ${CHART_HEIGHT}`}
              className="h-[200px] w-full min-w-[300px]"
            >
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = BASELINE_Y - (PLOT_HEIGHT * pct) / 100;
                return (
                  <line
                    key={pct}
                    x1={10}
                    x2={Math.max(370, points.length * 72 - 10)}
                    y1={y}
                    y2={y}
                    stroke="var(--border-color)"
                    strokeDasharray={pct === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                );
              })}

              {points.map((pt, idx) => {
                const viewW = Math.max(380, points.length * 72);
                const slotW = viewW / points.length;
                const centerX = idx * slotW + slotW / 2;
                const barW = Math.min(34, Math.max(18, Math.floor(slotW * 0.48)));

                const baseSeg = pt.paidMinor > 0n ? pt.paidMinor : pt.grossMinor;
                const advSeg = pt.advancesMinor > 0n ? pt.advancesMinor : 0n;
                const pendSeg = (pt.pendingMinor ?? 0n) > 0n ? pt.pendingMinor ?? 0n : 0n;

                const hBase = (ratioPercent(baseSeg, maxTotal) / 100) * PLOT_HEIGHT;
                const hAdv = (ratioPercent(advSeg, maxTotal) / 100) * PLOT_HEIGHT;
                const hPend = (ratioPercent(pendSeg, maxTotal) / 100) * PLOT_HEIGHT;

                const yBase = BASELINE_Y - hBase;
                const yAdv = yBase - hAdv;
                const yPend = yAdv - hPend;
                const isActive = activeIndex === idx;

                return (
                  <g
                    key={pt.label}
                    tabIndex={0}
                    role="button"
                    aria-label={`${pt.label}: Gross ${pt.grossFormatted}, Paid ${pt.paidFormatted}, Advances ${pt.advancesFormatted}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseLeave={() => setActiveIndex(null)}
                    onFocus={() => setActiveIndex(idx)}
                    onBlur={() => setActiveIndex(null)}
                    className="cursor-pointer outline-none"
                  >
                    {isActive && (
                      <rect
                        x={centerX - barW / 2 - 6}
                        y={PLOT_TOP_Y - 6}
                        width={barW + 12}
                        height={PLOT_HEIGHT + 12}
                        rx={8}
                        fill="var(--bg-subtle)"
                      />
                    )}
                    {hBase > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yBase}
                        width={barW}
                        height={Math.max(2, hBase)}
                        rx={3}
                        fill="var(--accent)"
                      />
                    )}
                    {hAdv > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yAdv - 1}
                        width={barW}
                        height={Math.max(2, hAdv)}
                        rx={2}
                        fill="#d97706"
                      />
                    )}
                    {hPend > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yPend - 2}
                        width={barW}
                        height={Math.max(2, hPend)}
                        rx={3}
                        fill="#64748b"
                      />
                    )}
                    <text
                      x={centerX}
                      y={188}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={isActive ? 700 : 500}
                      fill={isActive ? 'var(--text-primary)' : 'var(--text-secondary)'}
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Floating-style Tooltip Summary Bar */}
          <div
            className="mt-3 rounded-lg border px-3.5 py-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: activePoint ? 'var(--accent)' : 'var(--border-color)',
              color: 'var(--text-secondary)',
            }}
            aria-live="polite"
          >
            {activePoint ? (
              <div className="flex flex-wrap items-center justify-between gap-3 font-mono tabular-nums">
                <strong className="font-sans" style={{ color: 'var(--text-primary)' }}>
                  {activePoint.label}
                </strong>
                <span>Gross: <strong style={{ color: 'var(--text-primary)' }}>{activePoint.grossFormatted}</strong></span>
                <span>Paid: <strong style={{ color: 'var(--accent)' }}>{activePoint.paidFormatted}</strong></span>
                <span>Advances: <strong style={{ color: '#b45309' }}>{activePoint.advancesFormatted}</strong></span>
                {activePoint.pendingFormatted && (
                  <span>Pending: <strong>{activePoint.pendingFormatted}</strong></span>
                )}
              </div>
            ) : (
              <span>Hover or focus any stacked column to inspect exact minor-unit totals.</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
