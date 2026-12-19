/**
 * Offline Outbox Queue & Delta Push/Pull Sync Engine (Phase 4.1 V2)
 *
 * - Captures local create/update/soft-delete mutations in `sync_outbox`.
 * - Batched push with exponential backoff retry on network errors.
 * - Delta pull applying deterministic conflict resolution (`conflictResolver.ts`).
 * - Preserves exact string-encoded `bigint` minor-unit values (zero floats).
 */

import type { TableName } from '../core/types';
import {
  resolveSyncConflict,
  type ConflictItem,
  type ConflictStrategy,
} from './conflictResolver';
import type { SyncTransport } from './supabaseClient';

export type OutboxOperation = 'create' | 'update' | 'soft_delete';
export type OutboxStatus = 'pending' | 'synced' | 'conflict' | 'failed';

export interface SyncOutboxItem {
  id: string;
  table_name: TableName;
  record_id: string;
  operation: OutboxOperation;
  payload_json: string;
  client_updated_at: string;
  attempts: number;
  status: OutboxStatus;
  last_error?: string;
  next_retry_at?: string;
}

export interface OutboxStore {
  list(): SyncOutboxItem[];
  save(items: SyncOutboxItem[]): void;
}

export const DEFAULT_MAX_RETRIES = 5;
export const BASE_BACKOFF_MS = 1_000;
export const MAX_BACKOFF_MS = 60_000;

export function computeBackoffMs(attempts: number): number {
  const safeAttempts = Math.max(1, attempts);
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (safeAttempts - 1));
}

export class MemoryOutboxStore implements OutboxStore {
  private items: SyncOutboxItem[] = [];
  list(): SyncOutboxItem[] {
    return this.items.map((i) => ({ ...i }));
  }
  save(items: SyncOutboxItem[]): void {
    this.items = items.map((i) => ({ ...i }));
  }
}

const OUTBOX_STORAGE_KEY = 'saltrack.sync_outbox.v1';

export class LocalStorageOutboxStore implements OutboxStore {
  private fallback = new MemoryOutboxStore();

  list(): SyncOutboxItem[] {
    if (typeof globalThis.localStorage === 'undefined') return this.fallback.list();
    const raw = globalThis.localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as SyncOutboxItem[];
    } catch {
      return [];
    }
  }

  save(items: SyncOutboxItem[]): void {
    if (typeof globalThis.localStorage === 'undefined') {
      this.fallback.save(items);
      return;
    }
    globalThis.localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items));
  }
}

function makeOutboxId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `outbox-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

/** Appends a local mutation into the offline outbox queue. */
export function enqueueOutboxChange(
  store: OutboxStore,
  params: {
    tableName: TableName;
    recordId: string;
    operation: OutboxOperation;
    payload: Record<string, unknown>;
    clientUpdatedAt?: string;
  },
): SyncOutboxItem {
  const item: SyncOutboxItem = {
    id: makeOutboxId(),
    table_name: params.tableName,
    record_id: params.recordId,
    operation: params.operation,
    payload_json: JSON.stringify(params.payload),
    client_updated_at: params.clientUpdatedAt ?? new Date().toISOString(),
    attempts: 0,
    status: 'pending',
  };
  const current = store.list();
  store.save([...current, item]);
  return item;
}

export interface PushBatchResult {
  syncedCount: number;
  conflictCount: number;
  failedCount: number;
  retriedCount: number;
}

/**
 * Pushes all eligible `pending` outbox items grouped by table in batches.
 * Applies exponential backoff on transport failures and marks `failed` after `maxRetries`.
 */
export async function pushPendingChanges(params: {
  store: OutboxStore;
  transport: SyncTransport;
  nowMs?: number;
  maxRetries?: number;
}): Promise<PushBatchResult> {
  const nowMs = params.nowMs ?? Date.now();
  const maxRetries = params.maxRetries ?? DEFAULT_MAX_RETRIES;
  const items = params.store.list();

  const eligible = items.filter((item) => {
    if (item.status !== 'pending') return false;
    if (item.next_retry_at && Date.parse(item.next_retry_at) > nowMs) return false;
    return true;
  });

  if (eligible.length === 0) {
    return { syncedCount: 0, conflictCount: 0, failedCount: 0, retriedCount: 0 };
  }

  // Group eligible items by table_name for batched upserts
  const byTable = new Map<TableName, SyncOutboxItem[]>();
  for (const item of eligible) {
    const group = byTable.get(item.table_name) ?? [];
    group.push(item);
    byTable.set(item.table_name, group);
  }

  let syncedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;
  let retriedCount = 0;

  const updatedMap = new Map(items.map((i) => [i.id, { ...i }]));

  for (const [tableName, batch] of byTable.entries()) {
    try {
      const payloads = batch.map((item) => JSON.parse(item.payload_json) as Record<string, unknown>);
      const res = await params.transport.pushUpsertBatch(tableName, payloads);
      const syncedSet = new Set(res.syncedIds);
      const conflictSet = new Set(res.conflicts.map((c) => c.id));

      for (const item of batch) {
        const target = updatedMap.get(item.id)!;
        target.attempts += 1;
        if (conflictSet.has(item.record_id)) {
          target.status = 'conflict';
          conflictCount += 1;
        } else if (syncedSet.has(item.record_id)) {
          target.status = 'synced';
          target.last_error = undefined;
          target.next_retry_at = undefined;
          syncedCount += 1;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      for (const item of batch) {
        const target = updatedMap.get(item.id)!;
        target.attempts += 1;
        target.last_error = message;
        if (target.attempts >= maxRetries) {
          target.status = 'failed';
          failedCount += 1;
        } else {
          target.status = 'pending';
          target.next_retry_at = new Date(nowMs + computeBackoffMs(target.attempts)).toISOString();
          retriedCount += 1;
        }
      }
    }
  }

  params.store.save(Array.from(updatedMap.values()));
  return { syncedCount, conflictCount, failedCount, retriedCount };
}

export interface PullDeltasResult {
  appliedRecords: { tableName: TableName; payload: Record<string, unknown> }[];
  conflicts: ConflictItem[];
  latestRemoteAt: string | null;
}

/**
 * Pulls remote deltas since `sinceTimestamp` and runs deterministic conflict resolution
 * against provided local records.
 */
export async function pullRemoteDeltas(params: {
  transport: SyncTransport;
  tables: readonly TableName[];
  sinceTimestamp: string | null;
  getLocalRecord: (table: TableName, id: string) => Record<string, unknown> | null;
  preferredStrategy?: ConflictStrategy;
}): Promise<PullDeltasResult> {
  const appliedRecords: { tableName: TableName; payload: Record<string, unknown> }[] = [];
  const conflicts: ConflictItem[] = [];
  let latestRemoteAt = params.sinceTimestamp;

  for (const table of params.tables) {
    const remoteRows = await params.transport.pullDeltas(table, params.sinceTimestamp);
    for (const remote of remoteRows) {
      if (remote.updated_at && (!latestRemoteAt || remote.updated_at > latestRemoteAt)) {
        latestRemoteAt = remote.updated_at;
      }

      const local = params.getLocalRecord(table, remote.id);
      if (!local) {
        appliedRecords.push({ tableName: table, payload: remote.payload });
        continue;
      }

      const resolution = resolveSyncConflict({
        tableName: table,
        recordId: remote.id,
        localPayload: local,
        remotePayload: remote.payload,
        clientUpdatedAt: String(local.updated_at ?? ''),
        remoteUpdatedAt: remote.updated_at,
        preferredStrategy: params.preferredStrategy,
      });

      if (resolution.outcome === 'accept_remote') {
        appliedRecords.push({ tableName: table, payload: resolution.payload });
      } else if (resolution.outcome === 'flag_for_review') {
        conflicts.push(resolution.conflict);
      }
    }
  }

  return { appliedRecords, conflicts, latestRemoteAt };
}
