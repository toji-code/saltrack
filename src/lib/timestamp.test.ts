import { describe, expect, it } from 'vitest';
import { normalizeDbTimestampToUtcIso, parseDbTimestamp } from './timestamp';

describe('UTC-safe DB timestamp normalization', () => {
  it('treats bare SQLite YYYY-MM-DD HH:MM:SS strings as UTC', () => {
    expect(normalizeDbTimestampToUtcIso('2026-12-21 14:30:00')).toBe('2026-12-21T14:30:00Z');
    const d = parseDbTimestamp('2026-12-21 14:30:00');
    expect(d?.toISOString()).toBe('2026-12-21T14:30:00.000Z');
  });

  it('does not double-shift timestamps that already have UTC or offset designators', () => {
    expect(normalizeDbTimestampToUtcIso('2026-12-21T14:30:00Z')).toBe('2026-12-21T14:30:00Z');
    expect(normalizeDbTimestampToUtcIso('2026-12-21T14:30:00+05:30')).toBe('2026-12-21T14:30:00+05:30');
    expect(parseDbTimestamp('2026-12-21T14:30:00+05:30')?.toISOString()).toBe('2026-12-21T09:00:00.000Z');
  });

  it('handles empty and invalid values gracefully', () => {
    expect(parseDbTimestamp(null)).toBeNull();
    expect(parseDbTimestamp('')).toBeNull();
    expect(parseDbTimestamp('not-a-date')).toBeNull();
  });
});
