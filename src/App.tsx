import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarCheck2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Database,
  HandCoins,
  HelpCircle,
  History,
  Home,
  Keyboard,
  LayoutDashboard,
  Lock,
  Menu,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppLockOverlay } from './components/AppLockOverlay';
import { ClockSkewModal } from './components/ClockSkewModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { NavigationGestureIndicator } from './components/NavigationGestureIndicator';
import { OnboardingView } from './components/OnboardingView';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { SyncStatusBar } from './components/SyncStatusBar';
import { ViewLoadingSkeleton } from './components/ViewLoadingSkeleton';
import { WebShowcaseBanner } from './components/WebShowcaseBanner';
import { useRef, type ReactNode } from 'react';
import { useIdleLock } from './hooks/useIdleLock';
import { t } from './lib/i18n';
import {
  NAV_GROUPS,
  getNavGroupMeta,
  getNavItemMeta,
  isRouteAllowedForRole,
  parseRouteFromHash,
  type NavRoute,
} from './lib/navigation';
import { createDebouncedNavLogger } from './lib/telemetry';
import type { ClockSkewStatus } from './security/clockSkew';
import { getStorageAdapter } from './storage';
import { useInvalidateWorkspace, useWorkspaceData } from './storage/queries';
import { useAppStore } from './store/useAppStore';

const DashboardView = lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const EmployeesView = lazy(() =>
  import('./views/EmployeesView').then((m) => ({ default: m.EmployeesView })),
);
const RatesUnitsView = lazy(() =>
  import('./views/RatesUnitsView').then((m) => ({ default: m.RatesUnitsView })),
);
const WorkLogView = lazy(() =>
  import('./views/WorkLogView').then((m) => ({ default: m.WorkLogView })),
);
const AttendanceView = lazy(() =>
  import('./views/AttendanceView').then((m) => ({ default: m.AttendanceView })),
);
const LedgerPayrollView = lazy(() =>
  import('./views/LedgerPayrollView').then((m) => ({ default: m.LedgerPayrollView })),
);
const AdvancesLoansView = lazy(() =>
  import('./views/AdvancesLoansView').then((m) => ({ default: m.AdvancesLoansView })),
);
const AuditLogView = lazy(() =>
  import('./views/AuditLogView').then((m) => ({ default: m.AuditLogView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const EmployeePortalView = lazy(() =>
  import('./views/EmployeePortalView').then((m) => ({ default: m.EmployeePortalView })),
);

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

export function App() {
  const {
    activeRoute,
    theme,
    fontSizeScale,
    fontFamilyMode,
    fontWeightMode,
    language,
    activeFyId,
    activeUserId,
    essPreviewEmployeeId,
    sidebarOpen,
    sidebarCollapsed,
    hiddenRoutes,
    routeOrder,
    routeLabelOverrides,
    appLockEnabled,
    isLocked,
    idleTimeout,
    totpEnabled,
    totpSecretBase32,
    gmailRecoveryVerified,
    securityQuestions,
    syncStatus,
    syncPendingCount,
    syncConflicts,
    setActiveRoute,
    navigateHome,
    goBack,
    goForward,
    routeHistory,
    forwardHistory,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    setTheme,
    setActiveFyId,
    setActiveUserId,
    setEssPreviewEmployeeId,
    setSidebarOpen,
    setSidebarCollapsed,
    setIsLocked,
    resolveConflictItem,
  } = useAppStore();

  const [searchOpen, setSearchOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [clockSkewStatus, setClockSkewStatus] = useState<ClockSkewStatus | null>(null);
  const sidebarFilterRef = useRef<HTMLInputElement | null>(null);
  const navLoggerRef = useRef(createDebouncedNavLogger(1000));
  const prevRouteRef = useRef<NavRoute | null>(null);

  useIdleLock({
    enabled: appLockEnabled,
    isLocked,
    timeoutOption: idleTimeout,
    onIdle: () => setIsLocked(true),
  });

  const adapter = useMemo(() => getStorageAdapter(), []);
  const workspaceQuery = useWorkspaceData();
  const invalidateWorkspace = useInvalidateWorkspace();

  const refreshWorkspace = async () => {
    await invalidateWorkspace();
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Apply age-friendly accessibility typography settings globally
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      '--font-size-scale',
      fontSizeScale === 'xlarge' ? '19.5px' : fontSizeScale === 'large' ? '18px' : '16.5px',
    );
    root.style.setProperty(
      '--font-family-ui',
      fontFamilyMode === 'serif'
        ? 'Georgia, Cambria, "Times New Roman", serif'
        : fontFamilyMode === 'rounded'
          ? '"Segoe UI", system-ui, -apple-system, sans-serif'
          : 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    );
    root.style.setProperty('--font-weight-base', fontWeightMode === 'medium' ? '500' : '400');
  }, [fontSizeScale, fontFamilyMode, fontWeightMode]);

  // Keep activeRoute synced with browser Back/Forward hash navigation
  useEffect(() => {
    const onHashChange = () => {
      setActiveRoute(parseRouteFromHash(window.location.hash), { skipHash: true });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [setActiveRoute]);

  // Global keyboard navigation with editable-field guard
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (sidebarFilterRef.current && !sidebarCollapsed) {
          e.preventDefault();
          sidebarFilterRef.current.focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (shortcutsModalOpen) {
          setShortcutsModalOpen(false);
        } else if (privacyOpen) {
          setPrivacyOpen(false);
        } else if (alertsOpen) {
          setAlertsOpen(false);
        } else if (clockSkewStatus) {
          setClockSkewStatus(null);
        } else {
          goBack();
        }
        return;
      }
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goForward();
        return;
      }
      if (isEditable(e.target)) return;

      if (e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setActiveRoute('employees');
      } else if (e.altKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        setActiveRoute('work-log');
      } else if (e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setActiveRoute('payroll');
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen(!shortcutsModalOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    alertsOpen,
    clockSkewStatus,
    goBack,
    goForward,
    privacyOpen,
    searchOpen,
    setActiveRoute,
    setShortcutsModalOpen,
    shortcutsModalOpen,
    sidebarCollapsed,
  ]);

  // Touch `language` so React re-renders translated labels immediately on locale switch
  void language;

  const workspace = workspaceQuery.data;
  const company = workspace?.companies[0] ?? null;
  const activeFy = useMemo(() => {
    if (!workspace || workspace.financialYears.length === 0) return null;
    return (
      workspace.financialYears.find((fy) => fy.id === activeFyId) ??
      workspace.financialYears.find((fy) => fy.is_current === 1) ??
      workspace.financialYears[0] ??
      null
    );
  }, [workspace, activeFyId]);

  const activeUser = useMemo(() => {
    if (!workspace || workspace.users.length === 0) return null;
    return workspace.users.find((u) => u.id === activeUserId) ?? workspace.users[0] ?? null;
  }, [workspace, activeUserId]);

  const activeRole = useMemo(() => {
    if (!workspace || !activeUser) return null;
    return workspace.rolesPermissions.find((r) => r.id === activeUser.role_id) ?? null;
  }, [workspace, activeUser]);

  // Debounced structured telemetry audit logging for route transitions
  useEffect(() => {
    if (!company || !activeUser) return;
    if (prevRouteRef.current !== null && prevRouteRef.current !== activeRoute) {
      navLoggerRef.current.log({
        companyId: company.id,
        userId: activeUser.id,
        fromRoute: prevRouteRef.current,
        toRoute: activeRoute,
      });
    }
    prevRouteRef.current = activeRoute;
  }, [activeRoute, company, activeUser]);

  const resolveRouteLabel = (route: NavRoute) =>
    routeLabelOverrides[route] ?? t(getNavItemMeta(route).labelKey);

  // Build RBAC-filtered, user-ordered, user-hidden grouped sidebar sections
  const groupedNav = useMemo(() => {
    const hiddenSet = new Set<NavRoute>(hiddenRoutes);
    const orderedMetas = routeOrder
      .map((id) => getNavItemMeta(id))
      .filter((meta) => isRouteAllowedForRole(meta.id, activeRole))
      .filter((meta) => meta.isCore || !hiddenSet.has(meta.id));

    return NAV_GROUPS.map((group) => ({
      id: group.id,
      label: t(group.labelKey),
      items: orderedMetas
        .filter((meta) => meta.group === group.id)
        .map((meta) => ({
          id: meta.id,
          label: routeLabelOverrides[meta.id] ?? t(meta.labelKey),
          icon: ROUTE_ICONS[meta.id],
        })),
    })).filter((g) => g.items.length > 0);
  }, [routeOrder, hiddenRoutes, activeRole, routeLabelOverrides]);

  const currentMeta = getNavItemMeta(activeRoute);
  const currentGroupLabel = t(getNavGroupMeta(currentMeta.group).labelKey);
  const currentPageLabel = resolveRouteLabel(activeRoute);

  const pendingApprovalsCount = useMemo(
    () => (workspace?.workLogs ?? []).filter((w) => w.is_deleted === 0 && w.approval_status === 'pending').length,
    [workspace?.workLogs],
  );
  const alertCount =
    pendingApprovalsCount +
    (activeFy && activeFy.is_current === 0 ? 1 : 0) +
    (syncConflicts.length > 0 ? syncConflicts.length : 0);

  const userInitials = (activeUser?.display_name ?? 'OP')
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  // Isolated read-only Employee Self-Service (ESS) preview — hides admin chrome & company totals
  if (essPreviewEmployeeId && workspace && company) {
    return (
      <Suspense fallback={<ViewLoadingSkeleton />}>
        <EmployeePortalView
          employeeId={essPreviewEmployeeId}
          workspace={workspace}
          company={company}
          activeFyId={activeFy?.id ?? activeFyId}
          isAdminPreview
          onExitPreview={() => setEssPreviewEmployeeId(null)}
        />
      </Suspense>
    );
  }

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* Top Utility Bar (h-14, near-black #0b0c0e in Light mode) */}
      <header
        className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-5"
        style={{
          backgroundColor: 'var(--bg-topbar)',
          color: 'var(--text-topbar)',
          borderColor: 'var(--border-topbar)',
        }}
      >
        {/* Left: Mobile Menu + Brand Mark */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            className="rounded-md p-1.5 hover:bg-white/10 lg:hidden"
            aria-label="Open navigation menu"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('dashboard')}
            className="flex items-center gap-2 text-left"
          >
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-extrabold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              ST
            </span>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight">{t('app.name')}</div>
              <div className="hidden text-[10px] sm:block" style={{ color: 'var(--text-topbar-muted)' }}>
                {t('app.subtitle')}
              </div>
            </div>
          </button>
        </div>

        {/* Center: Pill Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="hidden max-w-md flex-1 items-center justify-between gap-3 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs transition-colors hover:bg-white/15 md:flex"
          style={{ color: 'var(--text-topbar-muted)' }}
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            <span>Search Employee or Work Log...</span>
          </span>
          <kbd className="rounded border border-white/20 px-1.5 py-0.5 text-[10px] font-semibold">
            Ctrl+K
          </kbd>
        </button>

        {/* Right: Utility Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open search"
            className="rounded-md p-1.5 hover:bg-white/10 md:hidden"
          >
            <Search className="h-4 w-4" />
          </button>

          {workspace && activeFy && (
            <div className="hidden items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2 py-1 text-xs font-semibold sm:inline-flex">
              <CalendarDays className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <select
                aria-label="Select active fiscal year"
                value={activeFy.id}
                onChange={(e) => setActiveFyId(e.target.value)}
                className="bg-transparent font-semibold outline-none"
              >
                {workspace.financialYears.map((fy) => (
                  <option key={fy.id} value={fy.id} className="text-black">
                    {fy.label} {fy.is_current === 0 ? '(Archived)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                title="Create / close / reopen Fiscal Years in Settings"
                aria-label="Manage fiscal years"
                onClick={() => setActiveRoute('settings')}
                className="ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold hover:bg-white/20"
                style={{ color: 'var(--accent)' }}
              >
                Manage
              </button>
            </div>
          )}

          {workspace && activeUser && workspace.users.length > 0 && (
            <label className="hidden items-center gap-1.5 rounded-md border border-white/15 bg-white/10 px-2 py-1 text-xs font-medium xl:inline-flex">
              <Users className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <select
                aria-label="Switch active operator user"
                value={activeUser.id}
                onChange={(e) => setActiveUserId(e.target.value)}
                className="bg-transparent font-medium outline-none"
              >
                {workspace.users.map((u) => {
                  const roleName =
                    workspace.rolesPermissions.find((r) => r.id === u.role_id)?.name ?? 'User';
                  return (
                    <option key={u.id} value={u.id} className="text-black">
                      {u.display_name} ({roleName})
                    </option>
                  );
                })}
              </select>
            </label>
          )}

          {appLockEnabled && (
            <button
              type="button"
              onClick={() => setIsLocked(true)}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2 py-1 text-xs font-semibold hover:bg-white/20"
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('lock.lockNow')}</span>
            </button>
          )}

          {/* Alerts / Notifications Popover */}
          <div className="relative">
            <button
              type="button"
              aria-label="Notifications and alerts"
              onClick={() => setAlertsOpen((o) => !o)}
              className="relative rounded-md p-1.5 hover:bg-white/10"
            >
              <Bell className="h-4 w-4" />
              {alertCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-black">
                  {alertCount}
                </span>
              )}
            </button>
            {alertsOpen && (
              <div
                className="absolute right-0 top-10 z-50 w-72 rounded-xl border p-3 text-xs shadow-xl"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="mb-2 flex items-center justify-between font-bold">
                  <span>Workspace Alerts</span>
                  <button type="button" onClick={() => setAlertsOpen(false)} aria-label="Close alerts">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="space-y-2">
                  <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--bg-app)' }}>
                    <SyncStatusBar
                      status={syncStatus}
                      pendingCount={syncPendingCount}
                      conflicts={syncConflicts}
                      activeRole={activeRole}
                      onResolveConflict={(conflictId) => resolveConflictItem(conflictId)}
                    />
                  </div>
                  {pendingApprovalsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        setActiveRoute('work-log');
                      }}
                      className="flex w-full items-center justify-between rounded-lg p-2 text-left hover:opacity-80"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-text)' }}
                    >
                      <span>{pendingApprovalsCount} pending work log(s)</span>
                      <span className="font-bold">Review →</span>
                    </button>
                  )}
                  {pendingApprovalsCount === 0 && syncConflicts.length === 0 && (
                    <p className="py-1" style={{ color: 'var(--text-secondary)' }}>
                      All caught up — no pending alerts.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setActiveRoute('settings')}
            aria-label="Open Settings"
            title="Settings"
            className="rounded-md p-1.5 hover:bg-white/10"
          >
            <Settings className="h-4 w-4" />
          </button>

          {/* Round Profile / Operator / Google Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((o) => !o)}
              aria-label="Profile and workspace menu"
              title={activeUser ? `${activeUser.display_name} (${activeRole?.name ?? 'User'})` : 'Operator'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 text-xs font-bold hover:bg-white/20"
              style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}
            >
              {userInitials}
            </button>
            {profileMenuOpen && (
              <div
                className="absolute right-0 top-10 z-50 w-64 space-y-2 rounded-xl border p-3 text-xs shadow-xl"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="border-b pb-2" style={{ borderColor: 'var(--border-color)' }}>
                  <div className="font-bold">{activeUser?.display_name ?? 'Owner'}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {company?.name ?? 'Workspace'} · {activeRole?.name ?? 'Owner'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setActiveRoute('settings');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:opacity-80"
                  style={{ backgroundColor: 'var(--bg-app)' }}
                >
                  <span>Settings, Theme &amp; Google Sync</span>
                  <Settings className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setShortcutsModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:opacity-80"
                  style={{ backgroundColor: 'var(--bg-app)' }}
                >
                  <span>Keyboard Shortcuts</span>
                  <Keyboard className="h-3.5 w-3.5" />
                </button>
                {appLockEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setIsLocked(true);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-semibold"
                    style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning-text)' }}
                  >
                    <span>{t('lock.lockNow')}</span>
                    <Lock className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body: Crisp Light Sidebar Rail + Main Content Canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Mobile Sidebar Backdrop */}
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 z-30 bg-black/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Left Sidebar Rail (crisp light surface in Light mode) */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r transition-all lg:static lg:translate-x-0 ${
            sidebarCollapsed ? 'w-16' : 'w-60'
          } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            color: 'var(--text-sidebar)',
            borderColor: 'var(--border-color)',
          }}
        >
          <div
            className="flex items-center justify-between border-b px-3 py-2.5"
            style={{ borderColor: 'var(--border-color)' }}
          >
            {!sidebarCollapsed && (
              <span className="truncate px-1 text-xs font-semibold" style={{ color: 'var(--text-sidebar-muted)' }}>
                {company?.name ?? t('app.brand')}
              </span>
            )}
            <button
              type="button"
              className="hidden rounded-md p-1 hover:opacity-75 lg:inline-flex"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              className="rounded p-1 lg:hidden"
              aria-label="Close sidebar"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 space-y-4 overflow-y-auto p-2.5" aria-label="Primary navigation">
            {!sidebarCollapsed && (
              <div className="px-1">
                <input
                  ref={sidebarFilterRef}
                  type="text"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Open anything... (Ctrl+F)"
                  aria-label="Filter navigation pages"
                  className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}
            {groupedNav.map((group) => {
              const q = sidebarFilter.trim().toLowerCase();
              const visibleItems = q
                ? group.items.filter((i) => i.label.toLowerCase().includes(q) || i.id.includes(q))
                : group.items;
              if (visibleItems.length === 0) return null;
              return (
                <div key={group.id} className="space-y-0.5">
                  {!sidebarCollapsed && (
                    <div
                      className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-sidebar-muted)' }}
                    >
                      {group.label}
                    </div>
                  )}
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = item.id === activeRoute;
                    const hasQuickAdd =
                      !sidebarCollapsed &&
                      (item.id === 'employees' || item.id === 'work-log' || item.id === 'advances');
                    return (
                      <div key={item.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          title={item.label}
                          aria-label={item.label}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => setActiveRoute(item.id)}
                          className={`flex flex-1 items-center rounded-lg border px-2.5 py-2 text-left text-[13px] transition-all ${
                            sidebarCollapsed ? 'justify-center' : 'gap-2.5'
                          } ${isActive ? 'font-semibold shadow-sm' : 'border-transparent font-medium hover:opacity-80'}`}
                          style={{
                            backgroundColor: isActive ? 'var(--sidebar-active-bg)' : 'transparent',
                            color: isActive ? 'var(--sidebar-active-text)' : 'var(--text-sidebar)',
                            borderColor: isActive ? 'var(--sidebar-active-border)' : 'transparent',
                          }}
                        >
                          <Icon
                            className="h-4 w-4 shrink-0 select-none"
                            style={{ color: isActive ? 'var(--accent)' : 'var(--text-sidebar-muted)' }}
                          />
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </button>
                        {hasQuickAdd && (
                          <button
                            type="button"
                            title={`Quick open ${item.label}`}
                            aria-label={`Quick add ${item.label}`}
                            onClick={() => setActiveRoute(item.id)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border opacity-70 hover:opacity-100"
                            style={{ borderColor: 'var(--border-color)' }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Bottom Rail: Support/Legal & Offline Status Badge */}
          <div className="space-y-2 border-t p-3 text-xs" style={{ borderColor: 'var(--border-color)' }}>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left font-medium hover:opacity-80"
                style={{ color: 'var(--text-sidebar-muted)' }}
              >
                <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                <span>Support &amp; Legal</span>
              </button>
            )}
            <div
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] font-semibold ${
                sidebarCollapsed ? 'justify-center' : ''
              }`}
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-primary)',
              }}
              title={`${adapter.descriptor.label} · ${adapter.descriptor.engineName}`}
            >
              <Monitor className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              {!sidebarCollapsed && <span className="truncate">{adapter.descriptor.label}</span>}
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* App-First Positioning Banner (Web builds only; hidden inside Tauri native app) */}
          <WebShowcaseBanner />

          {/* Persistent Archived FY Warning Banner (docs/SCOPE.md Pass 3) */}
          {activeFy && activeFy.is_current === 0 && (
            <div
              role="alert"
              className="flex items-center gap-2 border-b px-4 py-2 text-xs font-semibold sm:px-6"
              style={{
                backgroundColor: 'var(--warning-bg)',
                color: 'var(--warning-text)',
                borderColor: 'var(--warning-border)',
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{t('fy.nonCurrentBanner', { fy: activeFy.label })}</span>
            </div>
          )}

          {/* Sub-Header Action Bar: History Back/Forward, Non-Destructive Home & Shortcut Pills */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs sm:px-6"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={routeHistory.length <= 1}
                onClick={() => goBack()}
                aria-label="Go back"
                title="Back (Alt+←)"
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold disabled:opacity-40"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <button
                type="button"
                disabled={forwardHistory.length === 0}
                onClick={() => goForward()}
                aria-label="Go forward"
                title="Forward (Alt+→)"
                className="inline-flex items-center rounded-md border px-1.5 py-1 disabled:opacity-40"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigateHome()}
                aria-label="Go to Dashboard home"
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <Home className="h-3.5 w-3.5" /> Home
              </button>
              <span className="mx-1 hidden h-4 w-px sm:inline-block" style={{ backgroundColor: 'var(--border-color)' }} />
              <button
                type="button"
                onClick={() => setActiveRoute('employees')}
                className="hidden items-center gap-1 rounded-md px-2 py-1 font-semibold sm:inline-flex"
                style={{ backgroundColor: '#eff6ff', color: '#1d4ed8' }}
              >
                Staff <kbd className="text-[10px] opacity-70">Alt+S</kbd>
              </button>
              <button
                type="button"
                onClick={() => setActiveRoute('work-log')}
                className="hidden items-center gap-1 rounded-md px-2 py-1 font-semibold sm:inline-flex"
                style={{ backgroundColor: '#f0fdfa', color: '#0f766e' }}
              >
                Work Log <kbd className="text-[10px] opacity-70">Alt+W</kbd>
              </button>
              <button
                type="button"
                onClick={() => setActiveRoute('payroll')}
                className="hidden items-center gap-1 rounded-md px-2 py-1 font-semibold sm:inline-flex"
                style={{ backgroundColor: '#fef3c7', color: '#92400e' }}
              >
                Payroll <kbd className="text-[10px] opacity-70">Alt+P</kbd>
              </button>
            </div>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1 text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>{currentGroupLabel}</span>
              <ChevronRight className="h-3 w-3" />
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {currentPageLabel}
              </span>
            </nav>
          </div>

          {/* Workspace Body */}
          <main data-main-scroll="true" className="flex-1 overflow-y-auto px-4 pt-5 pb-8 sm:px-6">
            <div className="mx-auto w-full max-w-full min-w-0 overflow-x-hidden">
            {workspaceQuery.isLoading ? (
              <div className="py-12 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                Loading encrypted workspace adapter...
              </div>
            ) : workspaceQuery.isError ? (
              <div
                className="rounded-xl border p-6 text-sm"
                style={{
                  backgroundColor: 'var(--warning-bg)',
                  borderColor: 'var(--warning-border)',
                  color: 'var(--warning-text)',
                }}
              >
                Storage initialization failed:{' '}
                {workspaceQuery.error instanceof Error
                  ? workspaceQuery.error.message
                  : 'Unknown error'}
              </div>
            ) : !company || !activeFy ? (
              <OnboardingView onWorkspaceReady={refreshWorkspace} />
            ) : (
              <Suspense fallback={<ViewLoadingSkeleton />}>
                <div data-testid={`page-${activeRoute}`}>
                  {(() => {
                    const ROUTE_VIEW_MAP: Record<NavRoute, () => ReactNode> = {
                      dashboard: () => (
                        <DashboardView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          onNavigate={setActiveRoute}
                        />
                      ),
                      employees: () => (
                        <EmployeesView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          actorUserId={activeUser?.id ?? 'usr-owner'}
                          onRefresh={refreshWorkspace}
                        />
                      ),
                      rates: () => (
                        <RatesUnitsView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          onNavigate={setActiveRoute}
                          onRefresh={refreshWorkspace}
                        />
                      ),
                      'work-log': () => (
                        <WorkLogView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          onRefresh={refreshWorkspace}
                          onClockSkew={setClockSkewStatus}
                        />
                      ),
                      attendance: () => (
                        <AttendanceView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          actorUserId={activeUser?.id ?? 'usr-owner'}
                          onNavigate={setActiveRoute}
                          onRefresh={refreshWorkspace}
                        />
                      ),
                      payroll: () => (
                        <LedgerPayrollView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          onRefresh={refreshWorkspace}
                          onClockSkew={setClockSkewStatus}
                        />
                      ),
                      advances: () => (
                        <AdvancesLoansView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          actorUserId={activeUser?.id ?? 'usr-owner'}
                          onNavigate={setActiveRoute}
                          onRefresh={refreshWorkspace}
                          onClockSkew={setClockSkewStatus}
                        />
                      ),
                      audit: () => <AuditLogView workspace={workspace!} company={company} />,
                      settings: () => (
                        <SettingsView
                          workspace={workspace!}
                          company={company}
                          activeFy={activeFy}
                          activeRole={activeRole}
                          theme={theme}
                          onThemeChange={setTheme}
                          onSelectFy={setActiveFyId}
                          onSelectUser={setActiveUserId}
                          onRefresh={refreshWorkspace}
                          onClockSkew={setClockSkewStatus}
                        />
                      ),
                    };
                    return ROUTE_VIEW_MAP[activeRoute]();
                  })()}
                </div>
              </Suspense>
            )}
          </div>
        </main>

        {/* Thin Bottom Status Bar (DB Health, Offline-First Indicator & Legal Links) */}
        <footer
          className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-1.5 text-[11px] sm:px-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-secondary)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Database className="h-3 w-3" style={{ color: 'var(--accent)' }} />
              {adapter.descriptor.engineName}
            </span>
            <span className="hidden sm:inline">{t('legal.disclaimer')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="font-semibold underline"
              style={{ color: 'var(--accent)' }}
            >
              {t('privacy.link')}
            </button>
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              Privacy
            </a>
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              Terms
            </a>
          </div>
        </footer>
      </div>
      </div>

      <NavigationGestureIndicator />

      <KeyboardShortcutsModal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        employees={workspace?.employees ?? []}
        units={workspace?.units ?? []}
        onNavigate={setActiveRoute}
      />

      <PrivacyPolicyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <ClockSkewModal status={clockSkewStatus} onClose={() => setClockSkewStatus(null)} />

      <AppLockOverlay
        isLocked={appLockEnabled && isLocked}
        totpEnabled={totpEnabled}
        totpSecretBase32={totpSecretBase32}
        gmailRecoveryVerified={gmailRecoveryVerified}
        securityQuestions={securityQuestions}
        onUnlock={() => setIsLocked(false)}
        onClockSkew={setClockSkewStatus}
      />
    </div>
  );
}
