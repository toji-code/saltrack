/**
 * Platform auto-detection & StorageAdapter factory.
 * Returns the exact same `StorageAdapter` interface on both Tauri Desktop and Web Browser.
 */

import type { StorageAdapter } from './adapter';
import { TauriSqliteStorageAdapter } from './tauri/sqliteAdapter';
import { DexieStorageAdapter } from './web/dexieAdapter';

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

let cachedAdapter: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (!cachedAdapter) {
    cachedAdapter = isTauriRuntime()
      ? new TauriSqliteStorageAdapter()
      : new DexieStorageAdapter();
  }
  return cachedAdapter;
}

export * from './adapter';
