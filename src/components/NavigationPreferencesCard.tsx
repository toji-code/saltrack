import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { t } from '../lib/i18n';
import { getNavGroupMeta, getNavItemMeta } from '../lib/navigation';
import { useAppStore } from '../store/useAppStore';

export function NavigationPreferencesCard() {
  const {
    sidebarCollapsed,
    hiddenRoutes,
    routeOrder,
    routeLabelOverrides,
    defaultFilters,
    setSidebarCollapsed,
    toggleRouteVisibility,
    moveRouteOrder,
    setRouteLabelOverride,
    setDefaultFilters,
    resetNavPreferences,
  } = useAppStore();

  return (
    <section
      className="rounded-xl border p-5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            Navigation &amp; Workspace Personalization
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Customize sidebar labels for your industry, reorder pages, hide optional secondary pages, and set default filters.
          </p>
        </div>
        <button
          type="button"
          onClick={resetNavPreferences}
          className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
        </button>
      </div>

      {/* Compact Sidebar & Default Filter Controls */}
      <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <label
          className="flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 font-semibold"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        >
          <span>Compact Sidebar</span>
          <input
            type="checkbox"
            checked={sidebarCollapsed}
            onChange={(e) => setSidebarCollapsed(e.target.checked)}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Default Staff Status
          </span>
          <select
            value={defaultFilters.status}
            onChange={(e) => setDefaultFilters({ status: e.target.value })}
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="active">Active Only</option>
            <option value="all">All Statuses</option>
            <option value="inactive">Inactive / Archived</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Default Currency View
          </span>
          <select
            value={defaultFilters.currencyMode}
            onChange={(e) =>
              setDefaultFilters({
                currencyMode: e.target.value === 'native' ? 'native' : 'consolidated',
              })
            }
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="consolidated">Consolidated (Base Currency)</option>
            <option value="native">Native Amounts</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Default Dept Filter
          </span>
          <input
            type="text"
            value={defaultFilters.department}
            onChange={(e) => setDefaultFilters({ department: e.target.value || 'all' })}
            placeholder="all"
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
        </label>
      </div>

      {/* Sidebar Order, Visibility & Industry Label Overrides */}
      <div className="mt-4 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
        <table className="w-full min-w-[540px] text-left text-xs">
          <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <tr>
              <th className="px-3 py-2 font-bold">Page</th>
              <th className="px-3 py-2 font-bold">Group</th>
              <th className="px-3 py-2 font-bold">Custom Label Override</th>
              <th className="px-3 py-2 text-center font-bold">Visible</th>
              <th className="px-3 py-2 text-right font-bold">Order</th>
            </tr>
          </thead>
          <tbody>
            {routeOrder.map((route, idx) => {
              const meta = getNavItemMeta(route);
              const defaultLabel = t(meta.labelKey);
              const groupLabel = t(getNavGroupMeta(meta.group).labelKey);
              const isHidden = hiddenRoutes.includes(route);
              return (
                <tr key={route} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2 font-semibold">
                    {defaultLabel}
                    {meta.isCore && (
                      <span
                        className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
                      >
                        Core
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>
                    {groupLabel}
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      aria-label={`Custom label for ${defaultLabel}`}
                      placeholder={defaultLabel}
                      value={routeLabelOverrides[route] ?? ''}
                      onChange={(e) => setRouteLabelOverride(route, e.target.value)}
                      className="w-full max-w-[200px] rounded border px-2 py-1 text-[11px]"
                      style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                    />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Show ${defaultLabel} in sidebar`}
                      checked={!isHidden}
                      disabled={meta.isCore}
                      onChange={() => toggleRouteVisibility(route)}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`Move ${defaultLabel} up`}
                        onClick={() => moveRouteOrder(route, 'up')}
                        className="rounded border p-1 disabled:opacity-30"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === routeOrder.length - 1}
                        aria-label={`Move ${defaultLabel} down`}
                        onClick={() => moveRouteOrder(route, 'down')}
                        className="rounded border p-1 disabled:opacity-30"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
