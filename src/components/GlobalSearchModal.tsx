import { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  ClipboardList,
  HandCoins,
  History,
  LayoutDashboard,
  Ruler,
  Search,
  Settings,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { Employee, Unit } from '../core/types';
import { t } from '../lib/i18n';
import { NAV_ITEMS, getNavGroupMeta } from '../lib/navigation';
import { useAppStore, type NavRoute } from '../store/useAppStore';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  employees: readonly Employee[];
  units: readonly Unit[];
  onNavigate: (route: NavRoute) => void;
}

const ROUTE_ICONS: Record<NavRoute, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  employees: Users,
  rates: Tag,
  'work-log': ClipboardList,
  attendance: CalendarCheck2,
  payroll: Wallet,
  advances: HandCoins,
  audit: History,
  settings: Settings,
};

export function GlobalSearchModal({
  open,
  onClose,
  employees,
  units,
  onNavigate,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const routeLabelOverrides = useAppStore((s) => s.routeLabelOverrides);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const views = NAV_ITEMS.map((item) => ({
      route: item.id,
      label: routeLabelOverrides[item.id] ?? t(item.labelKey),
      groupLabel: t(getNavGroupMeta(item.group).labelKey),
      icon: ROUTE_ICONS[item.id],
    })).filter(
      (v) =>
        !q ||
        v.label.toLowerCase().includes(q) ||
        v.groupLabel.toLowerCase().includes(q) ||
        v.route.toLowerCase().includes(q),
    );
    const emps = employees
      .filter(
        (e) =>
          !q ||
          e.full_name.toLowerCase().includes(q) ||
          e.employee_code.toLowerCase().includes(q) ||
          (e.phone ?? '').toLowerCase().includes(q),
      )
      .slice(0, 6);
    const matchingUnits = units
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.code.toLowerCase().includes(q))
      .slice(0, 5);
    return { views, emps, matchingUnits };
  }, [query, employees, units, routeLabelOverrides]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-color)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.views.length > 0) {
                onNavigate(results.views[0]!.route);
                onClose();
              }
            }}
            placeholder="Search pages, employees, units..."
            className="w-full bg-transparent text-sm outline-none"
          />
          <button type="button" onClick={onClose} aria-label="Close search">
            <X className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 text-sm">
          {results.views.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Pages
              </div>
              {results.views.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route);
                      onClose();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:opacity-80"
                  >
                    <Icon className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                    <span className="font-medium">{item.label}</span>
                    <span className="ml-auto text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {item.groupLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {results.emps.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Employees
              </div>
              {results.emps.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => {
                    onNavigate('employees');
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:opacity-80"
                >
                  <span className="font-medium">{emp.full_name}</span>
                  <span className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                    {emp.employee_code} · {emp.work_mode}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.matchingUnits.length > 0 && (
            <div>
              <div className="px-2 py-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Units &amp; Rates
              </div>
              {results.matchingUnits.map((unit) => (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => {
                    onNavigate('rates');
                    onClose();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:opacity-80"
                >
                  <Ruler className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  <span className="font-medium">{unit.name}</span>
                  <span className="ml-auto text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                    {unit.code} ({unit.decimal_places}dp)
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.views.length === 0 && results.emps.length === 0 && results.matchingUnits.length === 0 && (
            <p className="px-3 py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              No matching pages, employees, or units.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
