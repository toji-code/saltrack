import { describe, expect, it } from 'vitest';
import type { Employee } from '../core/types';
import { generateRandomDek } from './crypto';
import {
  ENCRYPTED_FIELD_PREFIX,
  FieldEncryptionError,
  decryptFieldValue,
  decryptRecordFields,
  encryptFieldValue,
  encryptRecordFields,
  isEncryptedFieldValue,
} from './webFieldCrypto';

describe('Web Crypto AES-GCM Field Encryption Wrapper', () => {
  it('round-trips single field encryption/decryption and hides plaintext', async () => {
    const dek = generateRandomDek();
    const secret = 'ABCDE1234F';

    const encrypted = await encryptFieldValue(secret, dek, 'kyc_id_ref');
    expect(isEncryptedFieldValue(encrypted)).toBe(true);
    expect(encrypted?.startsWith(ENCRYPTED_FIELD_PREFIX)).toBe(true);
    expect(encrypted).not.toContain(secret);

    const decrypted = await decryptFieldValue(encrypted, dek, 'kyc_id_ref');
    expect(decrypted).toBe(secret);
  });

  it('round-trips sensitive Employee record fields while keeping indexes readable', async () => {
    const dek = generateRandomDek();
    const employee: Employee = {
      id: 'emp-1',
      company_id: 'co-1',
      role_id: 'r-1',
      employee_code: 'EMP-001',
      full_name: 'Aarav Sharma',
      phone: '+919876543210',
      kyc_id_ref: 'PAN-XYZ-1234',
      work_mode: 'hybrid',
      pay_cycle_override: null,
      currency_code: 'INR',
      base_salary_minor: '3500000',
      joined_on: '2026-04-01',
      exited_on: null,
      status: 'active',
      notes: 'UPI: aarav@okaxis',
      is_deleted: 0,
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
    };

    const stored = await encryptRecordFields('employees', employee, dek);
    // Non-sensitive index columns stay queryable
    expect(stored.id).toBe('emp-1');
    expect(stored.employee_code).toBe('EMP-001');
    expect(stored.status).toBe('active');
    // Sensitive fields are encrypted at rest
    expect(isEncryptedFieldValue(stored.phone)).toBe(true);
    expect(isEncryptedFieldValue(stored.kyc_id_ref)).toBe(true);
    expect(isEncryptedFieldValue(stored.base_salary_minor)).toBe(true);
    expect(isEncryptedFieldValue(stored.notes)).toBe(true);
    expect(stored.notes).not.toContain('aarav@okaxis');

    const restored = await decryptRecordFields('employees', stored, dek);
    expect(restored).toEqual(employee);
  });

  it('handles empty, null, undefined, and legacy plaintext values cleanly', async () => {
    const dek = generateRandomDek();
    expect(await encryptFieldValue(null, dek)).toBeNull();
    expect(await encryptFieldValue(undefined, dek)).toBeUndefined();
    expect(await encryptFieldValue('', dek)).toBe('');

    expect(await decryptFieldValue(null, null)).toBeNull();
    expect(await decryptFieldValue('', null)).toBe('');
    expect(await decryptFieldValue('legacy-plaintext', null)).toBe('legacy-plaintext');
  });

  it('rejects tampered ciphertext, wrong DEK, and missing DEK without wiping data', async () => {
    const dek = generateRandomDek();
    const wrongDek = generateRandomDek();
    const encrypted = await encryptFieldValue('500000', dek, 'amount_minor');

    // Wrong DEK
    await expect(decryptFieldValue(encrypted, wrongDek, 'amount_minor')).rejects.toMatchObject({
      name: 'FieldEncryptionError',
      code: 'DECRYPT_FAILED',
    });

    // Missing DEK
    await expect(decryptFieldValue(encrypted, null, 'amount_minor')).rejects.toMatchObject({
      name: 'FieldEncryptionError',
      code: 'KEY_MISSING',
    });

    // Tampered ciphertext
    const tampered = `${encrypted!.slice(0, -2)}${encrypted!.slice(-2, -1) === 'A' ? 'B' : 'A'}${encrypted!.slice(-1)}`;
    await expect(decryptFieldValue(tampered, dek, 'amount_minor')).rejects.toThrow(
      FieldEncryptionError,
    );

    // Malformed prefix format
    await expect(
      decryptFieldValue(`${ENCRYPTED_FIELD_PREFIX}broken_no_separator`, dek, 'amount_minor'),
    ).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
    });
  });
});
