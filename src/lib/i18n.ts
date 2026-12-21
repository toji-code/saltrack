/**
 * Pluggable Multi-Language i18n Pack System (docs/SCOPE.md Pass 10).
 * Supports dynamic locale switching (`en`, `hi`), automatic English fallback,
 * and `{placeholder}` interpolation.
 */

import { hi } from './locales/hi';

export type LanguageCode = 'en' | 'hi';

export const AVAILABLE_LOCALES: readonly { code: LanguageCode; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
];

export const en = {
  'app.name': 'SalTrack',
  'app.subtitle': 'Staff & Output Pay',
  'app.brand': 'by Saltrix',
  'nav.dashboard': 'Dashboard',
  'nav.employees': 'Employees',
  'nav.rates': 'Rates & Units',
  'nav.worklog': 'Work Logs',
  'nav.attendance': 'Attendance & Shifts',
  'nav.payroll': 'Payroll & Cycles',
  'nav.advances': 'Advances & Loans',
  'nav.ledger': 'Payroll & Cycles',
  'nav.audit': 'Audit Log',
  'nav.settings': 'Settings',
  'navGroup.overview': 'Overview',
  'navGroup.workforce': 'Workforce',
  'navGroup.operations': 'Operations',
  'navGroup.money': 'Money',
  'navGroup.governance': 'Governance',
  'navGroup.system': 'System',
  'fy.active': 'Active FY',
  'fy.nonCurrentBanner':
    'Viewing archived fiscal year ({fy}) — edits will trigger an Impact Preview before updating forward opening balances.',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.highContrast': 'High Contrast',
  'platform.label': 'Runtime Platform',
  'storage.label': 'Storage Adapter',
  'kpi.activeStaff': 'Active Staff',
  'kpi.outputValue': 'Total Output Value',
  'kpi.totalPaid': 'Total Paid',
  'kpi.pendingDues': 'Pending Net Dues',
  'kpi.advances': 'Outstanding Advances',
  'status.active': 'Active',
  'status.inactive': 'Inactive',
  'btn.save': 'Save',
  'btn.cancel': 'Cancel',
  'btn.close': 'Close',
  'btn.exportCsv': 'Export CSV',
  'lock.title': 'Workspace Locked',
  'lock.recoveryTitle': 'App Lock 2FA Recovery',
  'lock.lockNow': 'Lock Now',
  'lock.unlockPrompt': 'Enter your PIN or passphrase to unwrap the workspace key.',
  'lock.unlockBtn': 'Unlock Workspace',
  'lock.forgotPin': 'Forgot PIN? Use 2-of-3 Recovery',
  'privacy.title': 'Privacy Policy & Legal Disclaimer',
  'privacy.link': 'Privacy & Legal',
  'search.placeholder': 'Search',
  'settings.language': 'Language',
  'legal.disclaimer':
    'SalTrack is a business recordkeeping and payroll calculation tool — not certified tax or statutory filing software.',
} as const;

export type TranslationKey = keyof typeof en;
export type TranslationPack = Partial<Record<TranslationKey, string>>;

const dictionaries: Record<LanguageCode, TranslationPack> = {
  en,
  hi,
};

let activeLocale: LanguageCode = 'en';

export function getLocale(): LanguageCode {
  return activeLocale;
}

export function setLocale(code: LanguageCode): void {
  activeLocale = code;
}

export function registerLocalePack(code: LanguageCode, pack: TranslationPack): void {
  dictionaries[code] = { ...dictionaries[code], ...pack };
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  let output = template;
  for (const [k, v] of Object.entries(vars)) {
    output = output.replaceAll(`{${k}}`, String(v));
  }
  return output;
}

/**
 * Pure translation helper supporting explicit locale, English fallback, and `{var}` interpolation.
 */
export function translate(
  locale: LanguageCode,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const localized = dictionaries[locale]?.[key];
  const raw = localized ?? en[key];
  return interpolate(raw, vars);
}

/** Translates using the currently active locale with automatic English fallback. */
export function t(key: TranslationKey, vars?: Record<string, string | number>): string {
  return translate(activeLocale, key, vars);
}
