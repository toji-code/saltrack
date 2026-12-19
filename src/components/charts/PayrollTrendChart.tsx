import { useState } from 'react';
import { findMaxBigInt, ratioPercent } from './chartScale';

export interface PayrollTrendPoint {
  label: string;
  grossMinor: bigint;
  paidMinor: bigint;
  advancesMinor: bigint;
  grossFormatted: string;
  paidFormatted: string;
  advancesFormatted: string;
}

interface PayrollTrendChartProps {
  points: readonly PayrollTrendPoint[];
  granularityLabel?: string;
}

const CHART_HEIGHT = 180;
const BASELINE_Y = 152;
const PLOT_TOP_Y = 16;
const PLOT_HEIGHT = BASELINE_Y - PLOT_TOP_Y;

export function PayrollTrendChart({ points, granularityLabel = 'Period' }: PayrollTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const maxMinor = findMaxBigInt(
    points.flatMap((p) => [p.grossMinor, p.paidMinor, p.advancesMinor]),
  );

  const activePoint = activeIndex !== null ? points[activeIndex] ?? null : null;

  return (
    <section
      className="flex flex-col rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      aria-label="Payroll trend chart"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">Payroll Trend</h3>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Gross vs. Paid vs. Advances ({granularityLabel})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--accent)' }} />
            Gross
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: '#16a34a' }} />
            Paid
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: '#d97706' }} />
            Advances
          </span>
        </div>
      </div>

      {points.length === 0 || maxMinor === 0n ? (
        <div
          className="flex h-[180px] items-center justify-center rounded-lg border border-dashed text-xs"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
        >
          No payroll trend data in this date range.
        </div>
      ) : (
        <>
          <div className="w-full overflow-x-auto">
            <svg
              role="img"
              aria-label="Grouped bar chart comparing gross earned, net paid, and advances"
              viewBox={`0 0 ${Math.max(320, points.length * 64)} ${CHART_HEIGHT}`}
              className="h-[180px] w-full min-w-[280px]"
            >
              {/* Subtle horizontal gridlines */}
              {[0, 50, 100].map((pct) => {
                const y = BASELINE_Y - (PLOT_HEIGHT * pct) / 100;
                return (
                  <line
                    key={pct}
                    x1={8}
                    x2={Math.max(312, points.length * 64 - 8)}
                    y1={y}
                    y2={y}
                    stroke="var(--border-color)"
                    strokeDasharray={pct === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                );
              })}

              {points.map((pt, idx) => {
                const groupWidth = Math.max(320, points.length * 64) / points.length;
                const centerX = idx * groupWidth + groupWidth / 2;
                const barW = Math.min(12, Math.max(6, Math.floor((groupWidth - 20) / 3)));

                const hGross = (ratioPercent(pt.grossMinor, maxMinor) / 100) * PLOT_HEIGHT;
                const hPaid = (ratioPercent(pt.paidMinor, maxMinor) / 100) * PLOT_HEIGHT;
                const hAdv = (ratioPercent(pt.advancesMinor, maxMinor) / 100) * PLOT_HEIGHT;

                const isSelected = activeIndex === idx;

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
                    {isSelected && (
                      <rect
                        x={centerX - groupWidth * 0.42}
                        y={PLOT_TOP_Y - 4}
                        width={groupWidth * 0.84}
                        height={PLOT_HEIGHT + 8}
                        rx={6}
                        fill="var(--accent-soft)"
                        opacity={0.45}
                      />
                    )}
                    <rect
                      x={centerX - barW * 1.5 - 2}
                      y={BASELINE_Y - hGross}
                      width={barW}
                      height={Math.max(pt.grossMinor > 0n ? 2 : 0, hGross)}
                      rx={2}
                      fill="var(--accent)"
                    />
                    <rect
                      x={centerX - barW * 0.5}
                      y={BASELINE_Y - hPaid}
                      width={barW}
                      height={Math.max(pt.paidMinor > 0n ? 2 : 0, hPaid)}
                      rx={2}
                      fill="#16a34a"
                    />
                    <rect
                      x={centerX + barW * 0.5 + 2}
                      y={BASELINE_Y - hAdv}
                      width={barW}
                      height={Math.max(pt.advancesMinor > 0n ? 2 : 0, hAdv)}
                      rx={2}
                      fill="#d97706"
                    />
                    <text
                      x={centerX}
                      y={170}
                      textAnchor="middle"
                      fontSize={10}
                      fill="var(--text-secondary)"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Accessible Live Tooltip Bar */}
          <div
            className="mt-2 min-h-[28px] rounded-lg px-3 py-1.5 text-[11px]"
            style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)' }}
            aria-live="polite"
          >
            {activePoint ? (
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                <strong style={{ color: 'var(--text-primary)' }}>{activePoint.label}</strong>
                <span>Gross: {activePoint.grossFormatted}</span>
                <span>Paid: {activePoint.paidFormatted}</span>
                <span>Adv: {activePoint.advancesFormatted}</span>
              </div>
            ) : (
              <span>Hover or focus a bar group to inspect exact values.</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
