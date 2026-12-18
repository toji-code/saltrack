import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  ClipboardList,
  Contrast,
  Database,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  add,
  formatCurrency,
  formatDate,
  mulRate,
  parseDecimalToMinor,
  parseScaledQuantity,
  roundByRule,
} from './core/money';
import type { ThemeMode } from './core/types';
import { t } from './lib/i18n';
import { getStorageAdapter, ALL_TABLES } from './storage';
import { SAMPLE_FY_OPTIONS, useAppStore, type NavRoute } from './store/useAppStore';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: typeof LayoutDashboard;
  description: string;
}

export function App() {
  const {
    activeRoute,
    theme,
    activeFyId,
    numberLocale,
    dateFormat,
    roundingRule,
    sidebarOpen,
    setActiveRoute,
    setTheme,
    setActiveFyId,
    setNumberLocale,
    setDateFormat,
    setRoundingRule,
    setSidebarOpen,
  } = useAppStore();

  const adapter = useMemo(() => getStorageAdapter(), []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const storageStatusQuery = useQuery({
    queryKey: ['storage-bootstrap', adapter.descriptor.platform],
    queryFn: async () => {
      await adapter.initialize();
      const counts = await adapter.getRecordCounts();
      const latestTimestamp = await adapter.getLatestStoredTimestamp();
      return { counts, latestTimestamp };
    },
  });

  const navItems: readonly NavItem[] = [
    {
      id: 'dashboard',
      label: t('nav.dashboard'),
      icon: LayoutDashboard,
      description: 'Runtime diagnostics, platform parity check, and exact minor-unit math preview.',
    },
    {
      id: 'employees',
      label: t('nav.employees'),
      icon: Users,
      description:
        'Workforce directory (soft-archive lifecycle), units, and effective-dated rate cards (Employee > Role > Global).',
    },
    {
      id: 'worklog',
      label: t('nav.worklog'),
      icon: ClipboardList,
      description:
        'Keyboard-first daily output grid across piece-rate, task, hourly, overtime, shift, and hybrid modes.',
    },
    {
      id: 'ledger',
      label: t('nav.ledger'),
      icon: Wallet,
      description:
        'Append-only ledger, deduction priority order, advances/rollovers, split payouts, and PDF/WhatsApp slips.',
    },
    {
      id: 'settings',
      label: t('nav.settings'),
      icon: Settings,
      description:
        'Theme, number locale, date format, rounding rules, FY controls, RBAC, optional App Lock, and .saltrack backups.',
    },
  ];

  const activeFy = SAMPLE_FY_OPTIONS.find((fy) => fy.id === activeFyId) ?? SAMPLE_FY_OPTIONS[0]!;
  const currentNav = navItems.find((item) => item.id === activeRoute) ?? navItems[0]!;

  // Deterministic minor-unit demonstration (zero floats)
  const sampleSumMinor = add(parseDecimalToMinor('0.1', 2), parseDecimalToMinor('0.2', 2));
  const samplePieceMinor = mulRate(
    parseScaledQuantity('125.500', 3),
    3,
    parseDecimalToMinor('796.81', 2),
  );
  const roundedSampleMinor = roundByRule(samplePieceMinor, roundingRule, 2);

  const themeOptions: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
    { id: 'light', label: t('theme.light'), icon: Sun },
    { id: 'dark', label: t('theme.dark'), icon: Moon },
    { id: 'high-contrast', label: t('theme.highContrast'), icon: Contrast },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}>
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{
          backgroundColor: 'var(--bg-sidebar)',
          color: 'var(--text-sidebar)',
          borderColor: 'var(--border-color)',
        }}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                ST
              </span>
              <span className="text-lg font-bold tracking-tight">{t('app.name')}</span>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-sidebar-muted)' }}>
              {t('app.subtitle')} · {t('app.brand')}
            </p>
          </div>
          <button
            type="button"
            className="rounded p-1 lg:hidden"
            aria-label="Close sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeRoute;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveRoute(item.id)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--accent)' : 'transparent',
                  color: isActive ? 'var(--accent-contrast)' : 'var(--text-sidebar)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs" style={{ color: 'var(--text-sidebar-muted)' }}>
          <div className="flex items-center gap-2 font-medium" style={{ color: 'var(--text-sidebar)' }}>
            <Monitor className="h-3.5 w-3.5" />
            <span>{adapter.descriptor.label}</span>
          </div>
          <p className="mt-1 truncate">{adapter.descriptor.engineName}</p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header
          className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-md border p-1.5 lg:hidden"
              style={{ borderColor: 'var(--border-color)' }}
              aria-label="Open navigation menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-lg font-semibold">{currentNav.label}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Active FY Indicator Pill */}
            <label
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: activeFy.isCurrent ? 'var(--accent-soft)' : 'var(--warning-bg)',
                color: activeFy.isCurrent ? 'var(--text-primary)' : 'var(--warning-text)',
                borderColor: activeFy.isCurrent ? 'var(--accent)' : 'var(--warning-border)',
              }}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span>{t('fy.active')}:</span>
              <select
                aria-label="Select active fiscal year"
                value={activeFyId}
                onChange={(e) => setActiveFyId(e.target.value)}
                className="bg-transparent font-bold outline-none"
              >
                {SAMPLE_FY_OPTIONS.map((fy) => (
                  <option key={fy.id} value={fy.id} className="text-black">
                    {fy.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Theme Switcher */}
            <div
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
              role="group"
              aria-label="Display theme"
            >
              {themeOptions.map((option) => {
                const Icon = option.icon;
                const selected = theme === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    title={option.label}
                    aria-label={option.label}
                    onClick={() => setTheme(option.id)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
                      color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Persistent Active FY Warning Banner (docs/SCOPE.md Pass 3) */}
        {!activeFy.isCurrent && (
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
            <span>
              {activeFy.label} — {t('fy.nonCurrentBanner')}
            </span>
          </div>
        )}

        {/* Workspace Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-5xl space-y-6">
            <section
              className="rounded-xl border p-5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">{currentNav.label} — Phase 1.1 Scaffold</h2>
                  <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {currentNav.description}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
                  style={{
                    borderColor: 'var(--accent)',
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {adapter.descriptor.label}
                </span>
              </div>
            </section>

            {activeRoute === 'settings' ? (
              <section
                className="grid gap-4 rounded-xl border p-5 sm:grid-cols-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
              >
                <div>
                  <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Number Locale
                  </label>
                  <select
                    value={numberLocale}
                    onChange={(e) => setNumberLocale(e.target.value as 'indian' | 'international')}
                    className="mt-1.5 w-full rounded-md border px-3 py-2 text-sm"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  >
                    <option value="indian">Indian (1,00,000.00)</option>
                    <option value="international">International (100,000.00)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Date Format
                  </label>
                  <select
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value as 'DD/MM/YYYY' | 'MM/DD/YYYY')}
                    className="mt-1.5 w-full rounded-md border px-3 py-2 text-sm"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  >
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Rounding Rule
                  </label>
                  <select
                    value={roundingRule}
                    onChange={(e) => setRoundingRule(e.target.value as '0.01' | '0.50' | '1' | '1.00')}
                    className="mt-1.5 w-full rounded-md border px-3 py-2 text-sm"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  >
                    <option value="0.01">Nearest 0.01</option>
                    <option value="0.50">Nearest 0.50</option>
                    <option value="1">Nearest 1.00</option>
                  </select>
                </div>
              </section>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <section
                  className="rounded-xl border p-5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Database className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                    <span>Platform &amp; Storage Adapter</span>
                  </div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>{t('platform.label')}</dt>
                      <dd className="font-medium">{adapter.descriptor.label}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>{t('storage.label')}</dt>
                      <dd className="font-medium">{adapter.descriptor.engineName}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>Logical Tables</dt>
                      <dd className="font-medium">{ALL_TABLES.length} / 14 wired</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>Adapter Status</dt>
                      <dd className="font-medium">
                        {storageStatusQuery.isLoading
                          ? 'Initializing...'
                          : storageStatusQuery.isError
                            ? 'Error'
                            : 'Ready'}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {adapter.descriptor.encryptionStatus}
                  </p>
                </section>

                <section
                  className="rounded-xl border p-5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                >
                  <h3 className="text-sm font-semibold">Exact Minor-Unit Math Check</h3>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>0.10 + 0.20 (exact BigInt)</dt>
                      <dd className="font-mono font-semibold">
                        {formatCurrency(sampleSumMinor, numberLocale === 'indian' ? 'INR' : 'USD', {
                          locale: numberLocale,
                        })}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>125.500 kg × 796.81</dt>
                      <dd className="font-mono font-semibold">
                        {formatCurrency(
                          roundedSampleMinor,
                          numberLocale === 'indian' ? 'INR' : 'USD',
                          { locale: numberLocale },
                        )}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--text-secondary)' }}>Sample Date ({dateFormat})</dt>
                      <dd className="font-mono font-semibold">
                        {formatDate('2026-04-01', dateFormat)}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            )}
          </div>
        </main>

        {/* Legal Disclaimer Footer (docs/SCOPE.md Pass 10) */}
        <footer
          className="border-t px-4 py-2 text-center text-xs sm:px-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-secondary)',
          }}
        >
          {t('legal.disclaimer')}
        </footer>
      </div>
    </div>
  );
}
