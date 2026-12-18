/**
 * Lightweight i18n string wrapper (docs/SCOPE.md Pass 10).
 * English ships first; regional language packs can plug directly into `dictionaries`.
 */

const en = {
  'app.name': 'SalTrack',
  'app.subtitle': 'Staff & Output Pay',
  'app.brand': 'by Saltrix',
  'nav.dashboard': 'Dashboard',
  'nav.employees': 'Employees & Rates',
  'nav.worklog': 'Daily Work Log',
  'nav.ledger': 'Ledger & Payroll',
  'nav.settings': 'Settings',
  'fy.active': 'Active FY',
  'fy.nonCurrentBanner':
    'Viewing archived fiscal year. Changes require impact preview and audit logging.',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.highContrast': 'High Contrast',
  'platform.label': 'Runtime Platform',
  'storage.label': 'Storage Adapter',
  'legal.disclaimer':
    'SalTrack is a business recordkeeping and payroll calculation tool — not certified tax or statutory filing software.',
} as const;

export type TranslationKey = keyof typeof en;

export function t(key: TranslationKey): string {
  return en[key];
}
