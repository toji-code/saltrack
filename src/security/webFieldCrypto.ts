/**
 * SalTrack Web Field-Level Encryption Wrapper (AES-GCM 256-bit)
 *
 * Encrypts sensitive IndexedDB fields (salaries, KYC IDs, bank/UPI notes, emails, PIN hashes,
 * rate amounts, work-log gross amounts, ledger amounts, payout split refs) BEFORE writing to
 * Dexie/IndexedDB so raw browser DevTools inspection cannot read plaintext financial or PII data.
 *
 * Indexed keys (`id`, `company_id`, `employee_code`, `is_deleted`, dates, timestamps) remain
 * plaintext so Dexie queries, sorting, soft-delete filters, and ClockGuard keep working normally.
 */

import type { TableName } from '../core/types';
import {
  base64ToBytes,
  bytesToBase64,
  decryptAesGcm,
  encryptAesGcm,
  generateRandomDek,
  type EncryptedBlob,
} from './crypto';

export const ENCRYPTED_FIELD_PREFIX = 'enc:v1:';

export const SENSITIVE_TABLE_FIELDS: Readonly<Partial<Record<TableName, readonly string[]>>> = {
  employees: ['phone', 'kyc_id_ref', 'base_salary_minor', 'notes'],
  users: ['email', 'pin_hash'],
  rate_cards: ['rate_minor', 'bonus_tiers_json'],
  work_logs: ['applied_rate_minor', 'computed_amount_minor', 'notes'],
  ledger_entries: ['amount_minor', 'reason'],
  payout_splits: ['amount_minor', 'reference_id'],
};

export type FieldCryptoErrorCode = 'KEY_MISSING' | 'INVALID_FORMAT' | 'DECRYPT_FAILED';

export class FieldEncryptionError extends Error {
  constructor(
    message: string,
    public readonly code: FieldCryptoErrorCode,
    public readonly fieldName?: string,
  ) {
    super(message);
    this.name = 'FieldEncryptionError';
  }
}

export function isEncryptedFieldValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_FIELD_PREFIX);
}

function encodeBlob(blob: EncryptedBlob): string {
  return `${ENCRYPTED_FIELD_PREFIX}${blob.iv}:${blob.ciphertext}`;
}

function decodeBlob(encoded: string, fieldName?: string): EncryptedBlob {
  const withoutPrefix = encoded.slice(ENCRYPTED_FIELD_PREFIX.length);
  const sep = withoutPrefix.indexOf(':');
  if (sep <= 0 || sep === withoutPrefix.length - 1) {
    throw new FieldEncryptionError(
      `Malformed encrypted value${fieldName ? ` in field "${fieldName}"` : ''}. Stored record was left untouched.`,
      'INVALID_FORMAT',
      fieldName,
    );
  }
  return {
    alg: 'AES-GCM',
    iv: withoutPrefix.slice(0, sep),
    ciphertext: withoutPrefix.slice(sep + 1),
  };
}

/** Encrypts a single string field using AES-GCM 256-bit. Empty/null/undefined values pass through. */
export async function encryptFieldValue(
  value: string | null | undefined,
  dek: Uint8Array | CryptoKey | null,
  fieldName?: string,
): Promise<string | null | undefined> {
  if (value === null || value === undefined || value === '') {
    return value;
  }
  if (isEncryptedFieldValue(value)) {
    return value;
  }
  if (!dek) {
    throw new FieldEncryptionError(
      `Cannot encrypt${fieldName ? ` field "${fieldName}"` : ''}: active DEK is missing.`,
      'KEY_MISSING',
      fieldName,
    );
  }
  const blob = await encryptAesGcm(value, dek);
  return encodeBlob(blob);
}

/**
 * Decrypts a single `enc:v1:` string field using AES-GCM 256-bit.
 * - Empty/null/undefined and legacy plaintext values pass through cleanly.
 * - Throws `FieldEncryptionError` on missing/wrong DEK or tampered ciphertext (never wipes data).
 */
export async function decryptFieldValue(
  value: string | null | undefined,
  dek: Uint8Array | CryptoKey | null,
  fieldName?: string,
): Promise<string | null | undefined> {
  if (value === null || value === undefined || value === '') {
    return value;
  }
  if (!isEncryptedFieldValue(value)) {
    return value;
  }
  if (!dek) {
    throw new FieldEncryptionError(
      `Cannot decrypt${fieldName ? ` field "${fieldName}"` : ''}: active DEK is missing. IndexedDB record preserved intact.`,
      'KEY_MISSING',
      fieldName,
    );
  }
  const blob = decodeBlob(value, fieldName);
  try {
    return await decryptAesGcm(blob, dek);
  } catch {
    throw new FieldEncryptionError(
      `Failed to decrypt${fieldName ? ` field "${fieldName}"` : ''}: wrong DEK or tampered ciphertext. IndexedDB record preserved intact.`,
      'DECRYPT_FAILED',
      fieldName,
    );
  }
}

/** Returns a shallow clone with sensitive fields encrypted for the given table. */
export async function encryptRecordFields<T extends object>(
  tableName: TableName,
  record: T,
  dek: Uint8Array | CryptoKey | null,
): Promise<T> {
  const fields = SENSITIVE_TABLE_FIELDS[tableName];
  if (!fields || fields.length === 0) return record;

  const clone = { ...record } as Record<string, unknown>;
  for (const field of fields) {
    const raw = clone[field];
    if (typeof raw === 'string') {
      clone[field] = await encryptFieldValue(raw, dek, field);
    }
  }
  return clone as T;
}

/** Returns a shallow clone with sensitive `enc:v1:` fields decrypted for the given table. */
export async function decryptRecordFields<T extends object>(
  tableName: TableName,
  record: T,
  dek: Uint8Array | CryptoKey | null,
): Promise<T> {
  const fields = SENSITIVE_TABLE_FIELDS[tableName];
  if (!fields || fields.length === 0) return record;

  const clone = { ...record } as Record<string, unknown>;
  for (const field of fields) {
    const raw = clone[field];
    if (typeof raw === 'string' && isEncryptedFieldValue(raw)) {
      clone[field] = await decryptFieldValue(raw, dek, field);
    }
  }
  return clone as T;
}

// --- Local Web DEK slot helper (for non-AppLock sessions) ---

const DEFAULT_DEVICE_DEK_KEY = 'saltrack.web_dek.v1';

/**
 * Retrieves or generates the browser workspace 256-bit DEK stored as base64 in localStorage
 * (with in-memory fallback for Node/SSR test environments).
 */
export function getOrCreateWebLocalDek(
  storageKey: string = DEFAULT_DEVICE_DEK_KEY,
): Uint8Array<ArrayBuffer> {
  if (typeof globalThis.localStorage !== 'undefined') {
    const existing = globalThis.localStorage.getItem(storageKey);
    if (existing) {
      return base64ToBytes(existing);
    }
    const created = generateRandomDek();
    globalThis.localStorage.setItem(storageKey, bytesToBase64(created));
    return created;
  }
  return generateRandomDek();
}
