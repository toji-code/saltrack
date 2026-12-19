import { useState } from 'react';
import { computeDonutSegments } from './chartScale';

export interface DonutSliceInput {
  id: string;
  label: string;
  count: number;
  color: string;
}

interface AttendanceMixDonutProps {
  title: string;
  subtitle?: string;
  slices: readonly DonutSliceInput[];
}

const RADIUS = 54;
const STROKE = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function AttendanceMixDonut({ title, subtitle, slices }: AttendanceMixDonutProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const total = slices.reduce((acc, s) => acc + Math.max(0, s.count), 0);
  const segments = computeDonutSegments(slices, CIRCUMFERENCE);
  const activeSeg = segments.find((s) => s.id === hoveredId) ?? null;

  return (
    <section
      className="flex flex-col rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      aria-label={title}
    >
      <div className="mb-3">
        <h3 className="text-sm font-bold">{title}</h3>
        {subtitle && (
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        )}
      </div>

      {total === 0 ? (
        <div
          className="flex h-[180px] items-center justify-center rounded-lg border border-dashed text-xs"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
        >
          No records to summarize yet.
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-around">
          <div className="relative h-[144px] w-[144px] shrink-0">
            <svg viewBox="0 0 144 144" className="h-full w-full -rotate-90" role="img" aria-label={title}>
              <circle
                cx="72"
                cy="72"
                r={RADIUS}
                fill="none"
                stroke="var(--bg-subtle)"
                strokeWidth={STROKE}
              />
              {segments.map((seg) => (
                <circle
                  key={seg.id}
                  cx="72"
                  cy="72"
                  r={RADIUS}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={hoveredId === seg.id ? STROKE + 4 : STROKE}
                  strokeDasharray={`${seg.dashLength} ${CIRCUMFERENCE}`}
                  strokeDashoffset={seg.dashOffset}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(seg.id)}
                  onBlur={() => setHoveredId(null)}
                  className="cursor-pointer transition-all outline-none"
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-xl font-extrabold tabular-nums">
                {activeSeg ? activeSeg.count : total}
              </span>
              <span className="text-[10px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {activeSeg ? activeSeg.label : 'Total'}
              </span>
            </div>
          </div>

          <ul className="w-full max-w-[180px] space-y-1.5 text-xs">
            {slices.map((slice) => {
              const seg = segments.find((s) => s.id === slice.id);
              const pctLabel = seg ? `${Math.round(seg.percent)}%` : '0%';
              return (
                <li
                  key={slice.id}
                  onMouseEnter={() => setHoveredId(slice.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5"
                  style={{
                    backgroundColor: hoveredId === slice.id ? 'var(--bg-app)' : 'transparent',
                  }}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate">{slice.label}</span>
                  </span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums">
                    {slice.count} ({pctLabel})
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
