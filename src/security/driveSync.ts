/**
 * Google Drive REST API v3 Encrypted Backup Service (docs/SCOPE.md Pass 2)
 *
 * - Uploads ONLY AES-GCM encrypted `.saltrack` envelopes (never plaintext payroll data).
 * - Supports BOTH hidden `appDataFolder` AND optional user-visible `SalTrack Backups/` folder.
 * - Enforces rolling retention (keep last N backups, default 10).
 * - Restore ALWAYS flows through `stageAndValidateBackup()` so checksum/schema/Zod validation
 *   runs BEFORE touching live storage.
 */

import type { StorageAdapter } from '../storage/adapter';
import {
  CURRENT_SCHEMA_VERSION,
  stageAndValidateBackup,
  type StagedRestoreComparison,
} from './backup';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const VISIBLE_BACKUP_FOLDER_NAME = 'SalTrack Backups';
export const DEFAULT_RETENTION_COUNT = 10;

export type DriveBackupSpace = 'appDataFolder' | 'visibleFolder';

export interface DriveBackupFile {
  id: string;
  name: string;
  createdTime: string;
  sizeBytes: number;
  space: DriveBackupSpace;
}

export interface DriveSyncOptions {
  accessToken: string;
  space: DriveBackupSpace;
  fetchImpl?: typeof fetch;
}

function getFetch(fetchImpl?: typeof fetch): typeof fetch {
  return fetchImpl ?? globalThis.fetch;
}

function authHeaders(accessToken: string, extra?: Record<string, string>): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

/** Finds or creates the user-visible `SalTrack Backups/` folder on Google Drive. */
export async function ensureVisibleBackupFolder(
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const f = getFetch(fetchImpl);
  const query = encodeURIComponent(
    `name='${VISIBLE_BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const searchRes = await f(`${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=1`, {
    headers: authHeaders(accessToken),
  });
  if (!searchRes.ok) {
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}).`);
  }
  const searchJson = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (searchJson.files && searchJson.files.length > 0 && searchJson.files[0]) {
    return searchJson.files[0].id;
  }

  const createRes = await f(`${DRIVE_API_BASE}/files`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      name: VISIBLE_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create "${VISIBLE_BACKUP_FOLDER_NAME}" folder (${createRes.status}).`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/** Uploads an already-encrypted `.saltrack` payload using multipart upload. */
export async function uploadEncryptedBackupToDrive(
  encryptedSaltrackJson: string,
  fileName: string,
  options: DriveSyncOptions,
): Promise<DriveBackupFile> {
  const f = getFetch(options.fetchImpl);
  const parents =
    options.space === 'appDataFolder'
      ? ['appDataFolder']
      : [await ensureVisibleBackupFolder(options.accessToken, f)];

  const boundary = 'saltrack_multipart_boundary_v1';
  const metadata = {
    name: fileName.endsWith('.saltrack') ? fileName : `${fileName}.saltrack`,
    mimeType: 'application/json',
    parents,
  };

  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json',
    '',
    encryptedSaltrackJson,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await f(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,createdTime,size`,
    {
      method: 'POST',
      headers: authHeaders(options.accessToken, {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      }),
      body,
    },
  );

  if (!res.ok) {
    throw new Error(`Google Drive backup upload failed (${res.status}).`);
  }

  const data = (await res.json()) as {
    id: string;
    name: string;
    createdTime?: string;
    size?: string;
  };
  return {
    id: data.id,
    name: data.name,
    createdTime: data.createdTime ?? new Date().toISOString(),
    sizeBytes: Number(data.size ?? encryptedSaltrackJson.length),
    space: options.space,
  };
}

/** Lists encrypted `.saltrack` backups ordered newest-first. */
export async function listDriveBackups(options: DriveSyncOptions): Promise<DriveBackupFile[]> {
  const f = getFetch(options.fetchImpl);
  let url: string;

  if (options.space === 'appDataFolder') {
    const q = encodeURIComponent("name contains '.saltrack' and trashed=false");
    url = `${DRIVE_API_BASE}/files?spaces=appDataFolder&q=${q}&orderBy=createdTime%20desc&fields=files(id,name,createdTime,size)&pageSize=50`;
  } else {
    const folderId = await ensureVisibleBackupFolder(options.accessToken, f);
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    url = `${DRIVE_API_BASE}/files?q=${q}&orderBy=createdTime%20desc&fields=files(id,name,createdTime,size)&pageSize=50`;
  }

  const res = await f(url, { headers: authHeaders(options.accessToken) });
  if (!res.ok) {
    throw new Error(`Failed to list Google Drive backups (${res.status}).`);
  }

  const data = (await res.json()) as {
    files?: { id: string; name: string; createdTime?: string; size?: string }[];
  };
  return (data.files ?? []).map((file) => ({
    id: file.id,
    name: file.name,
    createdTime: file.createdTime ?? '',
    sizeBytes: Number(file.size ?? 0),
    space: options.space,
  }));
}

/** Deletes a specific backup file from Google Drive. */
export async function deleteDriveBackup(
  fileId: string,
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const f = getFetch(fetchImpl);
  const res = await f(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: authHeaders(accessToken),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete Drive backup ${fileId} (${res.status}).`);
  }
}

/**
 * Enforces rolling retention: keeps the newest `keepCount` backups (default 10)
 * and deletes older snapshots. Returns the IDs deleted.
 */
export async function pruneOldDriveBackups(
  options: DriveSyncOptions & { keepCount?: number },
): Promise<string[]> {
  const keepCount = Math.max(1, options.keepCount ?? DEFAULT_RETENTION_COUNT);
  const all = await listDriveBackups(options);
  const sorted = [...all].sort((a, b) => b.createdTime.localeCompare(a.createdTime));
  const toDelete = sorted.slice(keepCount);
  const deletedIds: string[] = [];

  for (const file of toDelete) {
    await deleteDriveBackup(file.id, options.accessToken, options.fetchImpl);
    deletedIds.push(file.id);
  }
  return deletedIds;
}

/** Downloads raw encrypted `.saltrack` content from Google Drive. */
export async function downloadDriveBackup(
  fileId: string,
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const f = getFetch(fetchImpl);
  const res = await f(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) {
    throw new Error(`Failed to download Drive backup ${fileId} (${res.status}).`);
  }
  return res.text();
}

/**
 * Downloads a Google Drive backup and ALWAYS stages & validates it through
 * `stageAndValidateBackup()` so the UI presents the Compare & Confirm dialog
 * and corrupt payloads never touch live storage.
 */
export async function stageRestoreFromDrive(params: {
  fileId: string;
  accessToken: string;
  encryptionKey: CryptoKey | Uint8Array;
  liveAdapter: StorageAdapter;
  supportedMaxSchemaVersion?: number;
  fetchImpl?: typeof fetch;
}): Promise<StagedRestoreComparison> {
  const rawEnvelope = await downloadDriveBackup(
    params.fileId,
    params.accessToken,
    params.fetchImpl,
  );
  return stageAndValidateBackup(
    rawEnvelope,
    params.encryptionKey,
    params.liveAdapter,
    params.supportedMaxSchemaVersion ?? CURRENT_SCHEMA_VERSION,
  );
}
