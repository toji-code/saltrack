/**
 * Optional Supabase Free-Tier Client & Config Guard (V2 Live Multi-User Sync)
 *
 * - Reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (zero hardcoded secrets).
 * - If unconfigured, `isSupabaseConfigured()` returns `false` and the app runs
 *   100% offline-only with local storage as the single source of truth.
 */

import type { TableName } from '../core/types';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseStatus {
  configured: boolean;
  url: string | null;
  message: string;
}

export interface RemoteSyncRecord {
  id: string;
  table_name: TableName;
  payload: Record<string, unknown>;
  updated_at: string;
  sync_version?: number;
}

export interface SyncTransport {
  ping(): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  pushUpsertBatch(
    table: TableName,
    records: readonly Record<string, unknown>[],
  ): Promise<{ syncedIds: string[]; conflicts: RemoteSyncRecord[] }>;
  pullDeltas(
    table: TableName,
    sinceTimestamp: string | null,
  ): Promise<RemoteSyncRecord[]>;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = ((import.meta.env?.VITE_SUPABASE_URL as string | undefined) ?? '').trim();
  const anonKey = ((import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim();
  if (!url || !anonKey) return null;
  return {
    url: url.replace(/\/+$/, ''),
    anonKey,
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export function getSupabaseStatus(): SupabaseStatus {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return {
      configured: false,
      url: null,
      message:
        'Supabase sync is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing). Running 100% offline-only.',
    };
  }
  return {
    configured: true,
    url: cfg.url,
    message: 'Supabase credentials detected. Ready for multi-user delta sync.',
  };
}

/**
 * Lightweight PostgREST transport (zero extra SDK bundle bloat).
 * Preserves exact string-encoded `bigint` minor units across JSON payloads.
 */
export class SupabaseRestTransport implements SyncTransport {
  constructor(
    private readonly config: SupabaseConfig,
    private readonly accessToken?: string,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  private headers(extra?: Record<string, string>): HeadersInit {
    return {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${this.accessToken ?? this.config.anonKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    try {
      const res = await this.fetchImpl(`${this.config.url}/rest/v1/companies?select=id&limit=1`, {
        method: 'GET',
        headers: this.headers(),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return { ok: false, latencyMs, message: `Supabase responded HTTP ${res.status}.` };
      }
      return { ok: true, latencyMs, message: `Connected (${latencyMs} ms).` };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Network error connecting to Supabase.',
      };
    }
  }

  async pushUpsertBatch(
    table: TableName,
    records: readonly Record<string, unknown>[],
  ): Promise<{ syncedIds: string[]; conflicts: RemoteSyncRecord[] }> {
    if (records.length === 0) return { syncedIds: [], conflicts: [] };

    const res = await this.fetchImpl(`${this.config.url}/rest/v1/${table}`, {
      method: 'POST',
      headers: this.headers({
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(records),
    });

    if (!res.ok) {
      throw new Error(`Supabase batch push failed for "${table}" (HTTP ${res.status}).`);
    }

    const syncedIds = records.map((r) => String(r.id));
    return { syncedIds, conflicts: [] };
  }

  async pullDeltas(
    table: TableName,
    sinceTimestamp: string | null,
  ): Promise<RemoteSyncRecord[]> {
    const query = sinceTimestamp
      ? `?updated_at=gt.${encodeURIComponent(sinceTimestamp)}&order=updated_at.asc&limit=500`
      : '?order=updated_at.asc&limit=500';
    const res = await this.fetchImpl(`${this.config.url}/rest/v1/${table}${query}`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`Supabase delta pull failed for "${table}" (HTTP ${res.status}).`);
    }
    const rows = (await res.json()) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id ?? ''),
      table_name: table,
      payload: row,
      updated_at: String(row.updated_at ?? ''),
      sync_version: typeof row.sync_version === 'number' ? row.sync_version : undefined,
    }));
  }
}

export function createSupabaseTransportIfConfigured(
  accessToken?: string,
): SyncTransport | null {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  return new SupabaseRestTransport(cfg, accessToken);
}
