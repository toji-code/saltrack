/**
 * Deterministic Sync Conflict Resolver (Phase 4.1 V2)
 *
 * Strategies:
 * - `last_write_wins`: allowed ONLY for non-financial metadata (e.g., employee phone/notes).
 * - `flag_for_review`: MANDATORY for financial/audit tables
 *   (`ledger_entries`, `work_logs`, `rate_cards`, `financial_years`) so concurrent money edits
 *   are NEVER silently overwritten.
 */

import type { TableName } from '../core/types';

export type ConflictStrategy = 'last_write_wins' | 'flag_for_review';

export const MANDATORY_REVIEW_TABLES: ReadonlySet<TableName> = new Set<TableName>([
  'ledger_entries',
  'work_logs',
  'rate_cards',
  'financial_years',
]);

export interface FieldDiff {
  field: string;
  localValue: string;
  remoteValue: string;
}

export interface ConflictItem {
  id: string;
  tableName: TableName;
  recordId: string;
  clientUpdatedAt: string;
  remoteUpdatedAt: string;
  localPayload: Record<string, unknown>;
  remotePayload: Record<string, unknown>;
  diffs: FieldDiff[];
}

export type ConflictResolutionResult =
  | { outcome: 'keep_local'; payload: Record<string, unknown> }
  | { outcome: 'accept_remote'; payload: Record<string, unknown> }
  | { outcome: 'flag_for_review'; conflict: ConflictItem };

/** Always enforces `flag_for_review` for financial tables regardless of user preference. */
export function effectiveConflictStrategy(
  tableName: TableName,
  preferred: ConflictStrategy = 'last_write_wins',
): ConflictStrategy {
  if (MANDATORY_REVIEW_TABLES.has(tableName)) {
    return 'flag_for_review';
  }
  return preferred;
}

function stringifyVal(value: unknown): string {
  if (value === null || value === undefined) return '∅';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

/** Computes exact field-level differences between local and remote JSON objects. */
export function computeFieldDiffs(
  localPayload: Record<string, unknown>,
  remotePayload: Record<string, unknown>,
): FieldDiff[] {
  const keys = new Set([...Object.keys(localPayload), ...Object.keys(remotePayload)]);
  const diffs: FieldDiff[] = [];

  for (const field of Array.from(keys).sort()) {
    if (field === 'updated_at' || field === 'sync_version') continue;
    const lv = stringifyVal(localPayload[field]);
    const rv = stringifyVal(remotePayload[field]);
    if (lv !== rv) {
      diffs.push({ field, localValue: lv, remoteValue: rv });
    }
  }
  return diffs;
}

/**
 * Resolves a local-vs-remote delta deterministically.
 * - Identical payloads short-circuit cleanly with `keep_local`.
 * - Financial tables ALWAYS return `flag_for_review` when payloads differ.
 * - Non-financial tables compare UTC timestamps when `last_write_wins` is active.
 */
export function resolveSyncConflict(params: {
  tableName: TableName;
  recordId: string;
  localPayload: Record<string, unknown>;
  remotePayload: Record<string, unknown>;
  clientUpdatedAt: string;
  remoteUpdatedAt: string;
  preferredStrategy?: ConflictStrategy;
}): ConflictResolutionResult {
  const diffs = computeFieldDiffs(params.localPayload, params.remotePayload);
  if (diffs.length === 0) {
    return { outcome: 'keep_local', payload: params.localPayload };
  }

  const strategy = effectiveConflictStrategy(
    params.tableName,
    params.preferredStrategy ?? 'last_write_wins',
  );

  if (strategy === 'flag_for_review') {
    return {
      outcome: 'flag_for_review',
      conflict: {
        id: `${params.tableName}:${params.recordId}`,
        tableName: params.tableName,
        recordId: params.recordId,
        clientUpdatedAt: params.clientUpdatedAt,
        remoteUpdatedAt: params.remoteUpdatedAt,
        localPayload: params.localPayload,
        remotePayload: params.remotePayload,
        diffs,
      },
    };
  }

  // Last-Write-Wins (non-financial metadata only)
  const localMs = Date.parse(params.clientUpdatedAt) || 0;
  const remoteMs = Date.parse(params.remoteUpdatedAt) || 0;
  if (remoteMs > localMs) {
    return { outcome: 'accept_remote', payload: params.remotePayload };
  }
  return { outcome: 'keep_local', payload: params.localPayload };
}
