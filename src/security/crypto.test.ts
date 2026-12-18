import { describe, expect, it } from 'vitest';
import {
  TauriKeyStoreStub,
  WebKeyStore,
  buildOtpAuthUri,
  decryptAesGcm,
  encryptAesGcm,
  generateRandomDek,
  generateTotpCode,
  generateTotpSecret,
  hashSecurityAnswer,
  sha256Hex,
  unwrapDekWithPassphrase,
  validateAppLockRecovery,
  verifySecurityAnswer,
  verifySha256Hex,
  verifyTotpCode,
  wrapDekWithPassphrase,
} from './crypto';

describe('Security Envelope & Crypto Primitives', () => {
  it('round-trips AES-GCM 256-bit encryption and rejects tampered ciphertext or wrong key', async () => {
    const dek = generateRandomDek();
    const otherDek = generateRandomDek();
    const plaintext = JSON.stringify({ company: 'Saltrix', totalMinor: '10000050' });

    const encrypted = await encryptAesGcm(plaintext, dek);
    expect(encrypted.alg).toBe('AES-GCM');
    expect(encrypted.ciphertext).not.toContain('Saltrix');

    const decrypted = await decryptAesGcm(encrypted, dek);
    expect(decrypted).toBe(plaintext);

    // Wrong key fails cleanly
    await expect(decryptAesGcm(encrypted, otherDek)).rejects.toThrow();

    // Tampered ciphertext fails cleanly
    const flipped =
      encrypted.ciphertext.slice(0, -2) +
      (encrypted.ciphertext.slice(-2, -1) === 'A' ? 'B' : 'A') +
      encrypted.ciphertext.slice(-1);
    await expect(decryptAesGcm({ ...encrypted, ciphertext: flipped }, dek)).rejects.toThrow();
  });

  it('wraps and unwraps a random DEK with PBKDF2 passphrase and fails on wrong PIN', async () => {
    const dek = generateRandomDek();
    const wrapped = await wrapDekWithPassphrase(dek, '246810', 10_000);
    expect(wrapped.kdf).toBe('PBKDF2-SHA256');

    const unwrapped = await unwrapDekWithPassphrase(wrapped, '246810');
    expect(Array.from(unwrapped)).toEqual(Array.from(dek));

    await expect(unwrapDekWithPassphrase(wrapped, '000000')).rejects.toThrow();
  });

  it('generates and verifies SHA-256 checksums accurately', async () => {
    const payload = '{"format":"saltrack-backup","amount":"5000"}';
    const digest = await sha256Hex(payload);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifySha256Hex(payload, digest)).toBe(true);
    expect(await verifySha256Hex(`${payload} `, digest)).toBe(false);
  });

  it('hashes and verifies security question answers case-insensitively with per-answer salt', async () => {
    const hashed = await hashSecurityAnswer('q1', 'First workshop city?', 'Mumbai', 10_000);
    expect(hashed.hash).not.toContain('mumbai');
    expect(await verifySecurityAnswer(hashed, '  mumbai  ')).toBe(true);
    expect(await verifySecurityAnswer(hashed, 'Delhi')).toBe(false);
  });

  it('enforces the mandatory 2-of-3 recovery rule for enabling App Lock', async () => {
    const sq = await hashSecurityAnswer('q1', 'Pet name?', 'Bruno', 10_000);
    const secret = generateTotpSecret();

    expect(
      validateAppLockRecovery({
        totpEnabled: false,
        gmailRecoveryVerified: false,
        securityQuestions: [],
      }).allowed,
    ).toBe(false);

    expect(
      validateAppLockRecovery({
        totpEnabled: true,
        totpSecretBase32: secret,
        gmailRecoveryVerified: false,
        securityQuestions: [],
      }).allowed,
    ).toBe(false);

    expect(
      validateAppLockRecovery({
        totpEnabled: true,
        totpSecretBase32: secret,
        gmailRecoveryVerified: false,
        securityQuestions: [sq],
      }).allowed,
    ).toBe(true);

    expect(
      validateAppLockRecovery({
        totpEnabled: false,
        gmailRecoveryVerified: true,
        securityQuestions: [sq],
      }).allowed,
    ).toBe(true);
  });

  it('generates valid otpauth URIs and verifies TOTP codes with ±1 window tolerance', async () => {
    const secret = generateTotpSecret();
    const uri = buildOtpAuthUri({ secretBase32: secret, accountName: 'owner@saltrix.app' });
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);

    const now = 1_760_000_000_000;
    const code = await generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyTotpCode(secret, code, now)).toBe(true);
    expect(await verifyTotpCode(secret, code, now + 29_000)).toBe(true);
    expect(await verifyTotpCode(secret, code, now + 5 * 60_000)).toBe(false);
  });

  it('supports KeyStore get/set/clear for Web and Tauri stubs', async () => {
    const dek = generateRandomDek();
    const env = await wrapDekWithPassphrase(dek, 'secret', 10_000);

    for (const store of [new WebKeyStore(), new TauriKeyStoreStub()]) {
      expect(await store.getWrappedDek()).toBeNull();
      await store.setWrappedDek(env);
      expect(await store.getWrappedDek()).toEqual(env);
      await store.clear();
      expect(await store.getWrappedDek()).toBeNull();
    }
  });
});
