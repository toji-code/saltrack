/**
 * SalTrack Encrypted `.saltrack` Backup & Safe Restore Staging
 *
 * Implements (docs/SCOPE.md Pass 2 & docs/SECURITY.md §3):
 * - Deterministic 14-table serialization
 * - Envelope metadata: `{ format: "saltrack-backup", schemaVersion, createdAt, recordCounts, sha256 }`
 * - AES-GCM 256-bit encryption BEFORE leaving the device
 * - Restore ALWAYS stages & validates checksum, schema version, and Zod schemas on EVERY table
 *   BEFORE touching live storage, returning a comparison object for the user confirmation dialog.
 */

import { z } from 'zod';
import {
  auditLogEntrySchema,
  backupMetaSchema,
  companySchema,
  employeeSchema,
  financialYearSchema,
  ledgerEntrySchema,
  payCycleSchema,
  payoutSplitSchema,
  rateCardSchema,
  rolePermissionsSchema,
  settingRecordSchema,
  unitSchema,
  userSchema,
  workLogSchema,
} from '../core/schemas';
import type { EntityTableMap, RecordCounts, TableName } from '../core/types';
import { ALL_TABLES, type StorageAdapter } from '../storage/adapter';
import {
  decryptAesGcm,
  encryptAesGcm,
  sha256Hex,
  verifySha256Hex,
  type EncryptedBlob,
} from './crypto';

export const BACKUP_FORMAT_MAGIC = 'saltrack-backup' as const;
export const CURRENT_SCHEMA_VERSION = 1;

export type BackupSnapshotTables = {
  [K in TableName]: EntityTableMap[K][];
};

export interface BackupHeader {
  format: typeof BACKUP_FORMAT_MAGIC;
  schemaVersion: number;
  createdAt: string;
  recordCounts: RecordCounts;
  sha256: string;
}

export interface SalTrackBackupEnvelope extends BackupHeader {
  encrypted: EncryptedBlob;
}

export interface StagedRestoreComparison {
  localCounts: RecordCounts;
  backupCounts: RecordCounts;
  localLatestAt: string | null;
  backupLatestAt: string | null;
  schemaVersion: number;
  createdAt: string;
  sha256Verified: true;
  stagedTables: BackupSnapshotTables;
}

export type BackupValidationErrorCode =
  | 'INVALID_ENVELOPE'
  | 'DECRYPT_FAILED'
  | 'CHECKSUM_MISMATCH'
  | 'SCHEMA_VERSION_UNSUPPORTED'
  | 'TABLE_VALIDATION_FAILED';

export class BackupValidationError extends Error {
  constructor(
    message: string,
    public readonly code: BackupValidationErrorCode,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

const TABLE_ZOD_SCHEMAS: { [K in TableName]: z.ZodType<EntityTableMap[K]> } = {
  companies: companySchema,
  financial_years: financialYearSchema,
  roles_permissions: rolePermissionsSchema,
  users: userSchema,
  employees: employeeSchema,
  units: unitSchema,
  rate_cards: rateCardSchema,
  pay_cycles: payCycleSchema,
  work_logs: workLogSchema,
  ledger_entries: ledgerEntrySchema,
  payout_splits: payoutSplitSchema,
  audit_log: auditLogEntrySchema,
  backups_meta: backupMetaSchema,
  settings: settingRecordSchema,
};

/** Deterministic recursive key sorting so identical payloads always yield the same SHA-256 hash. */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const entries = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(record[k])}`);
  return `{${entries.join(',')}}`;
}

async function readAllTables(adapter: StorageAdapter): Promise<BackupSnapshotTables> {
  const [
    companies,
    financial_years,
    roles_permissions,
    users,
    employees,
    units,
    rate_cards,
    pay_cycles,
    work_logs,
    ledger_entries,
    payout_splits,
    audit_log,
    backups_meta,
    settings,
  ] = await Promise.all([
    adapter.companies.listAll({ includeDeleted: true }),
    adapter.financialYears.listAll({ includeDeleted: true }),
    adapter.rolesPermissions.listAll({ includeDeleted: true }),
    adapter.users.listAll({ includeDeleted: true }),
    adapter.employees.listAll({ includeDeleted: true }),
    adapter.units.listAll({ includeDeleted: true }),
    adapter.rateCards.listAll({ includeDeleted: true }),
    adapter.payCycles.listAll({ includeDeleted: true }),
    adapter.workLogs.listAll({ includeDeleted: true }),
    adapter.ledgerEntries.listAll({ includeDeleted: true }),
    adapter.payoutSplits.listAll({ includeDeleted: true }),
    adapter.auditLog.listAll(),
    adapter.backupsMeta.listAll({ includeDeleted: true }),
    adapter.settings.listAll({ includeDeleted: true }),
  ]);

  return {
    companies,
    financial_years,
    roles_permissions,
    users,
    employees,
    units,
    rate_cards,
    pay_cycles,
    work_logs,
    ledger_entries,
    payout_splits,
    audit_log,
    backups_meta,
    settings,
  };
}

function computeCounts(tables: BackupSnapshotTables): RecordCounts {
  return {
    companies: tables.companies.length,
    financial_years: tables.financial_years.length,
    roles_permissions: tables.roles_permissions.length,
    users: tables.users.length,
    employees: tables.employees.length,
    units: tables.units.length,
    rate_cards: tables.rate_cards.length,
    pay_cycles: tables.pay_cycles.length,
    work_logs: tables.work_logs.length,
    ledger_entries: tables.ledger_entries.length,
    payout_splits: tables.payout_splits.length,
    audit_log: tables.audit_log.length,
    backups_meta: tables.backups_meta.length,
    settings: tables.settings.length,
  };
}

function findLatestTimestamp(tables: BackupSnapshotTables): string | null {
  const candidates: string[] = [];
  for (const row of tables.audit_log) {
    candidates.push(row.timestamp);
  }
  for (const row of tables.work_logs) {
    candidates.push(row.created_at);
  }
  if (candidates.length === 0) return null;
  return candidates.sort().at(-1) ?? null;
}

/**
 * Exports all 14 tables from the adapter into an encrypted `.saltrack` JSON envelope string.
 */
export async function exportEncryptedBackup(
  adapter: StorageAdapter,
  encryptionKey: CryptoKey | Uint8Array,
  options?: { schemaVersion?: number; createdAt?: string; includePhotos?: boolean },
): Promise<string> {
  const schemaVersion = options?.schemaVersion ?? CURRENT_SCHEMA_VERSION;
  const createdAt = options?.createdAt ?? new Date().toISOString();
  const includePhotos = options?.includePhotos ?? true;
  const rawTables = await readAllTables(adapter);
  const tables: BackupSnapshotTables = includePhotos
    ? rawTables
    : {
        ...rawTables,
        work_logs: rawTables.work_logs.map((wl) => {
          if (!wl.photo_proof_thumb_data_url) return wl;
          const rest = { ...wl };
          delete rest.photo_proof_thumb_data_url;
          return rest;
        }),
      };
  const recordCounts = computeCounts(tables);

  const canonicalPayload = canonicalJsonStringify(tables);
  const sha256 = await sha256Hex(canonicalPayload);
  const encrypted = await encryptAesGcm(canonicalPayload, encryptionKey);

  const envelope: SalTrackBackupEnvelope = {
    format: BACKUP_FORMAT_MAGIC,
    schemaVersion,
    createdAt,
    recordCounts,
    sha256,
    encrypted,
  };

  return JSON.stringify(envelope);
}

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT_MAGIC),
  schemaVersion: z.number().int().min(1),
  createdAt: z.string().min(10),
  recordCounts: z.record(z.string(), z.number().int().min(0)),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  encrypted: z.object({
    alg: z.literal('AES-GCM'),
    iv: z.string().min(1),
    ciphertext: z.string().min(1),
  }),
});

/**
 * Stages, decrypts, verifies SHA-256 checksum, checks schema compatibility, and Zod-validates
 * EVERY row across ALL 14 tables WITHOUT touching the live storage adapter.
 *
 * Returns a `StagedRestoreComparison` object so the UI can display the mandatory
 * Compare Timestamps & Record Counts Dialog before committing.
 */
export async function stageAndValidateBackup(
  rawEnvelopeJson: string,
  encryptionKey: CryptoKey | Uint8Array,
  liveAdapter: StorageAdapter,
  supportedMaxSchemaVersion: number = CURRENT_SCHEMA_VERSION,
): Promise<StagedRestoreComparison> {
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawEnvelopeJson);
  } catch (err) {
    throw new BackupValidationError('Backup file is not valid JSON.', 'INVALID_ENVELOPE', err);
  }

  const envelopeResult = envelopeSchema.safeParse(parsedRaw);
  if (!envelopeResult.success) {
    throw new BackupValidationError(
      'Invalid .saltrack backup envelope header.',
      'INVALID_ENVELOPE',
      envelopeResult.error.flatten(),
    );
  }
  const envelope = envelopeResult.data;

  if (envelope.schemaVersion > supportedMaxSchemaVersion) {
    throw new BackupValidationError(
      `Backup schema version ${envelope.schemaVersion} is newer than supported version ${supportedMaxSchemaVersion}.`,
      'SCHEMA_VERSION_UNSUPPORTED',
    );
  }

  let decryptedPayload: string;
  try {
    decryptedPayload = await decryptAesGcm(envelope.encrypted, encryptionKey);
  } catch (err) {
    throw new BackupValidationError(
      'Failed to decrypt backup payload. Key may be incorrect or file is corrupted.',
      'DECRYPT_FAILED',
      err,
    );
  }

  const checksumOk = await verifySha256Hex(decryptedPayload, envelope.sha256);
  if (!checksumOk) {
    throw new BackupValidationError(
      'Backup SHA-256 integrity checksum mismatch. Aborting restore with zero data loss.',
      'CHECKSUM_MISMATCH',
    );
  }

  let parsedTables: unknown;
  try {
    parsedTables = JSON.parse(decryptedPayload);
  } catch (err) {
    throw new BackupValidationError(
      'Decrypted backup payload is not valid JSON.',
      'TABLE_VALIDATION_FAILED',
      err,
    );
  }

  if (typeof parsedTables !== 'object' || parsedTables === null || Array.isArray(parsedTables)) {
    throw new BackupValidationError(
      'Decrypted backup payload must be a table map object.',
      'TABLE_VALIDATION_FAILED',
    );
  }

  const rawMap = parsedTables as Record<string, unknown>;
  const validatedTables: Record<string, unknown[]> = {};

  for (const tableName of ALL_TABLES) {
    const rows = rawMap[tableName];
    if (!Array.isArray(rows)) {
      throw new BackupValidationError(
        `Missing or invalid table array "${tableName}" in backup payload.`,
        'TABLE_VALIDATION_FAILED',
      );
    }
    const rowSchema = TABLE_ZOD_SCHEMAS[tableName];
    const validRows: unknown[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const result = rowSchema.safeParse(rows[i]);
      if (!result.success) {
        throw new BackupValidationError(
          `Schema validation failed for "${tableName}" row ${i}.`,
          'TABLE_VALIDATION_FAILED',
          result.error.flatten(),
        );
      }
      validRows.push(result.data);
    }
    validatedTables[tableName] = validRows;
  }

  const stagedTables = validatedTables as unknown as BackupSnapshotTables;
  const [localCounts, localLatestAt] = await Promise.all([
    liveAdapter.getRecordCounts(),
    liveAdapter.getLatestStoredTimestamp(),
  ]);

  return {
    localCounts,
    backupCounts: computeCounts(stagedTables),
    localLatestAt,
    backupLatestAt: findLatestTimestamp(stagedTables),
    schemaVersion: envelope.schemaVersion,
    createdAt: envelope.createdAt,
    sha256Verified: true,
    stagedTables,
  };
}

/**
 * Applies a previously validated `StagedRestoreComparison` inside an atomic transaction.
 * Should ONLY be called after explicit user confirmation from the Compare & Confirm Dialog.
 */
export async function applyStagedBackup(
  adapter: StorageAdapter,
  staged: StagedRestoreComparison,
): Promise<void> {
  const { stagedTables } = staged;
  await adapter.withTransaction(ALL_TABLES, async () => {
    await adapter.companies.upsertMany(stagedTables.companies);
    await adapter.financialYears.upsertMany(stagedTables.financial_years);
    await adapter.rolesPermissions.upsertMany(stagedTables.roles_permissions);
    await adapter.users.upsertMany(stagedTables.users);
    await adapter.employees.upsertMany(stagedTables.employees);
    await adapter.units.upsertMany(stagedTables.units);
    await adapter.rateCards.upsertMany(stagedTables.rate_cards);
    await adapter.payCycles.upsertMany(stagedTables.pay_cycles);
    await adapter.workLogs.upsertMany(stagedTables.work_logs);
    await adapter.ledgerEntries.upsertMany(stagedTables.ledger_entries);
    await adapter.payoutSplits.upsertMany(stagedTables.payout_splits);
    for (const row of stagedTables.audit_log) {
      const existing = await adapter.auditLog.getById(row.id);
      if (!existing) {
        await adapter.auditLog.append(row);
      }
    }
    await adapter.backupsMeta.upsertMany(stagedTables.backups_meta);
    await adapter.settings.upsertMany(stagedTables.settings);
  });
}
