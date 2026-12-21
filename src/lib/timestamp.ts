/**
 * UTC-Safe Database Timestamp Normalization.
 *
 * Bare SQLite/DB strings like "2026-12-21 14:30:00" lack timezone offsets and
 * would otherwise be parsed as local time by `new Date()`. We normalize bare
 * strings to UTC ISO ("2026-12-21T14:30:00Z") while leaving strings that already
 * contain `Z` or `±HH:MM` offsets untouched (never double-shifting).
 */

const BARE_SQL_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const BARE_ISO_NO_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

export function normalizeDbTimestampToUtcIso(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;
  if (BARE_SQL_TIMESTAMP_RE.test(trimmed)) {
    return `${trimmed.replace(' ', 'T')}Z`;
  }
  if (BARE_ISO_NO_TZ_RE.test(trimmed)) {
    return `${trimmed}Z`;
  }
  return trimmed;
}

export function parseDbTimestamp(input: string | null | undefined): Date | null {
  if (!input) return null;
  const normalized = normalizeDbTimestampToUtcIso(input);
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalTimestamp(
  input: string | null | undefined,
  locale?: string,
): string {
  const date = parseDbTimestamp(input);
  if (!date) return '—';
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
