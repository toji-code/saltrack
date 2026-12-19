import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, registerLocalePack, setLocale, t, translate } from './i18n';

describe('Pluggable i18n language packs', () => {
  afterEach(() => {
    setLocale('en');
  });

  it('switches between English and Hindi dynamically', () => {
    expect(getLocale()).toBe('en');
    expect(t('nav.dashboard')).toBe('Dashboard');

    setLocale('hi');
    expect(getLocale()).toBe('hi');
    expect(t('nav.dashboard')).toBe('डैशबोर्ड');
    expect(t('lock.lockNow')).toBe('अभी लॉक करें');
  });

  it('interpolates placeholders cleanly in both locales', () => {
    expect(translate('en', 'fy.nonCurrentBanner', { fy: 'FY 2025-26' })).toContain('FY 2025-26');
    expect(translate('hi', 'fy.nonCurrentBanner', { fy: 'FY 2025-26' })).toContain('FY 2025-26');
  });

  it('falls back to English when a translation key is missing from a pack', () => {
    registerLocalePack('hi', { 'btn.save': undefined });
    expect(translate('hi', 'btn.save')).toBe('Save');
  });
});
