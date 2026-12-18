/**
 * SalTrack Security Envelope & Optional App Lock Primitives
 *
 * Implements (docs/SECURITY.md & docs/SCOPE.md Pass 1):
 * - Random 256-bit DEK generation (CSPRNG)
 * - AES-GCM 256-bit authenticated encryption / decryption (Web Crypto API)
 * - PBKDF2 key derivation & DEK wrapping/unwrapping for optional PIN/password App Lock
 * - SHA-256 checksum generation & verification
 * - Salted PBKDF2 hashing for security question recovery answers
 * - Client-side TOTP (RFC 6238 / `otpauth`) URI generation & verification
 * - Mandatory 2-of-3 recovery rule enforcement when enabling App Lock
 * - KeyStore interface (Web implementation + Tauri OS Keychain stub with Linux fallback note)
 */

export const AES_GCM_KEY_BITS = 256;
export const AES_GCM_IV_BYTES = 12;
export const PBKDF2_DEFAULT_ITERATIONS = 100_000;
export const PBKDF2_SALT_BYTES = 16;

export interface EncryptedBlob {
  alg: 'AES-GCM';
  iv: string; // base64
  ciphertext: string; // base64 (includes GCM auth tag)
}

export interface WrappedDekEnvelope {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  encryptedDek: EncryptedBlob;
}

export interface HashedSecurityQuestion {
  id: string;
  question: string;
  salt: string; // base64
  hash: string; // hex PBKDF2-SHA256
  iterations: number;
}

export interface AppLockRecoveryConfig {
  totpEnabled: boolean;
  totpSecretBase32?: string;
  gmailRecoveryVerified: boolean;
  securityQuestions: readonly HashedSecurityQuestion[];
}

export interface RecoveryValidationResult {
  allowed: boolean;
  configuredCount: number;
  configuredMethods: readonly ('totp' | 'gmail' | 'security_questions')[];
  reason: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getSubtleCrypto(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this runtime.');
  }
  return globalThis.crypto.subtle;
}

function getRandomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(length);
  const bytes = new Uint8Array(buf);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Generates a fresh cryptographically random 256-bit Data Encryption Key (DEK). */
export function generateRandomDek(): Uint8Array<ArrayBuffer> {
  return getRandomBytes(AES_GCM_KEY_BITS / 8);
}

/** Computes a lowercase 64-character hex SHA-256 digest of a UTF-8 string or byte array. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  const digest = await getSubtleCrypto().digest('SHA-256', toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest));
}

/** Verifies an expected hex SHA-256 checksum in constant time. */
export async function verifySha256Hex(
  input: string | Uint8Array,
  expectedHex: string,
): Promise<boolean> {
  const actual = await sha256Hex(input);
  return constantTimeEqual(actual.toLowerCase(), expectedHex.trim().toLowerCase());
}

/** Imports raw 32-byte key material as an AES-GCM CryptoKey. */
async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  return getSubtleCrypto().importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM', length: AES_GCM_KEY_BITS },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Derives a 256-bit AES-GCM key from a passphrase/PIN using PBKDF2-SHA256. */
export async function deriveKeyFromSecret(
  secret: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_DEFAULT_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(secret)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: AES_GCM_KEY_BITS },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypts a UTF-8 plaintext string with AES-GCM 256-bit. */
export async function encryptAesGcm(
  plaintext: string,
  keyOrRawDek: CryptoKey | Uint8Array,
): Promise<EncryptedBlob> {
  const key = keyOrRawDek instanceof Uint8Array ? await importAesKey(keyOrRawDek) : keyOrRawDek;
  const iv = getRandomBytes(AES_GCM_IV_BYTES);
  const cipherBuffer = await getSubtleCrypto().encrypt(
    { name: 'AES-GCM', iv },
    key,
    toArrayBuffer(encoder.encode(plaintext)),
  );
  return {
    alg: 'AES-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

/** Decrypts an AES-GCM blob back to UTF-8 plaintext. Throws on wrong key or tampered payload. */
export async function decryptAesGcm(
  blob: EncryptedBlob,
  keyOrRawDek: CryptoKey | Uint8Array,
): Promise<string> {
  if (blob.alg !== 'AES-GCM') {
    throw new Error(`Unsupported encryption algorithm: ${String(blob.alg)}`);
  }
  const key = keyOrRawDek instanceof Uint8Array ? await importAesKey(keyOrRawDek) : keyOrRawDek;
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const plainBuffer = await getSubtleCrypto().decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  return decoder.decode(plainBuffer);
}

/** Wraps a random DEK using a PIN or passphrase via PBKDF2-SHA256 + AES-GCM. */
export async function wrapDekWithPassphrase(
  dek: Uint8Array,
  passphrase: string,
  iterations: number = PBKDF2_DEFAULT_ITERATIONS,
): Promise<WrappedDekEnvelope> {
  if (passphrase.length === 0) {
    throw new Error('Passphrase or PIN cannot be empty.');
  }
  const salt = getRandomBytes(PBKDF2_SALT_BYTES);
  const kek = await deriveKeyFromSecret(passphrase, salt, iterations);
  const encryptedDek = await encryptAesGcm(bytesToBase64(dek), kek);
  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    encryptedDek,
  };
}

/** Unwraps a previously wrapped DEK using a PIN or passphrase. Throws cleanly on mismatch. */
export async function unwrapDekWithPassphrase(
  envelope: WrappedDekEnvelope,
  passphrase: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const salt = base64ToBytes(envelope.salt);
  const kek = await deriveKeyFromSecret(passphrase, salt, envelope.iterations);
  const dekB64 = await decryptAesGcm(envelope.encryptedDek, kek);
  return base64ToBytes(dekB64);
}

/** Hashes a security question answer using PBKDF2-SHA256 with a random per-answer salt. */
export async function hashSecurityAnswer(
  id: string,
  question: string,
  answer: string,
  iterations: number = PBKDF2_DEFAULT_ITERATIONS,
): Promise<HashedSecurityQuestion> {
  const normalized = answer.trim().toLowerCase();
  const salt = getRandomBytes(PBKDF2_SALT_BYTES);
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(normalized)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    256,
  );
  return {
    id,
    question,
    salt: bytesToBase64(salt),
    hash: bytesToHex(new Uint8Array(bits)),
    iterations,
  };
}

/** Verifies a user's answer against a stored hashed security question. */
export async function verifySecurityAnswer(
  record: HashedSecurityQuestion,
  candidateAnswer: string,
): Promise<boolean> {
  const normalized = candidateAnswer.trim().toLowerCase();
  const salt = base64ToBytes(record.salt);
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(normalized)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: record.iterations, hash: 'SHA-256' },
    baseKey,
    256,
  );
  return constantTimeEqual(bytesToHex(new Uint8Array(bits)), record.hash.toLowerCase());
}

/**
 * Enforces the mandatory 2-of-3 recovery rule (docs/SCOPE.md Pass 1) before App Lock can be enabled.
 */
export function validateAppLockRecovery(config: AppLockRecoveryConfig): RecoveryValidationResult {
  const configuredMethods: ('totp' | 'gmail' | 'security_questions')[] = [];

  if (config.totpEnabled && config.totpSecretBase32 && config.totpSecretBase32.length >= 16) {
    configuredMethods.push('totp');
  }
  if (config.gmailRecoveryVerified) {
    configuredMethods.push('gmail');
  }
  if (config.securityQuestions.length >= 1) {
    configuredMethods.push('security_questions');
  }

  const allowed = configuredMethods.length >= 2;
  return {
    allowed,
    configuredCount: configuredMethods.length,
    configuredMethods,
    reason: allowed
      ? `App Lock recovery satisfied (${configuredMethods.length}/3 methods configured).`
      : `Enabling App Lock requires at least 2 of 3 recovery methods (currently ${configuredMethods.length}/3 configured: TOTP, Gmail recovery, hashed security questions).`,
  };
}

// --- Client-side TOTP (RFC 6238 / otpauth) helpers ---

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | (bytes[i] ?? 0);
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean.charAt(i);
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new SyntaxError(`Invalid Base32 character in TOTP secret: "${ch}"`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const buf = new ArrayBuffer(bytes.length);
  const out = new Uint8Array(buf);
  out.set(bytes);
  return out;
}

/** Generates a random 160-bit Base32 TOTP secret. */
export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(getRandomBytes(byteLength));
}

/** Builds a standard `otpauth://` URI compatible with Google Authenticator, Authy, 1Password, etc. */
export function buildOtpAuthUri(params: {
  secretBase32: string;
  accountName: string;
  issuer?: string;
  digits?: number;
  periodSeconds?: number;
}): string {
  const issuer = params.issuer ?? 'SalTrack';
  const digits = params.digits ?? 6;
  const period = params.periodSeconds ?? 30;
  const label = encodeURIComponent(`${issuer}:${params.accountName}`);
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

/** Generates a 6-digit RFC 6238 TOTP code for a given Unix timestamp (ms). */
export async function generateTotpCode(
  secretBase32: string,
  timestampMs: number = Date.now(),
  periodSeconds = 30,
  digits = 6,
): Promise<string> {
  const counter = Math.floor(timestampMs / 1000 / periodSeconds);
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(4, counter >>> 0, false);
  view.setUint32(0, Math.floor(counter / 0x100000000) >>> 0, false);

  const keyBytes = base32Decode(secretBase32);
  const cryptoKey = await getSubtleCrypto().importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const hmac = new Uint8Array(await getSubtleCrypto().sign('HMAC', cryptoKey, counterBuf));
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  const mod = 10 ** digits;
  return (binary % mod).toString().padStart(digits, '0');
}

/** Verifies a TOTP code allowing ±windowSteps (default 1 = ±30s) clock tolerance. */
export async function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs: number = Date.now(),
  windowSteps = 1,
  periodSeconds = 30,
): Promise<boolean> {
  const cleaned = candidateCode.trim();
  if (!/^\d{6}$/.test(cleaned)) return false;

  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const code = await generateTotpCode(
      secretBase32,
      timestampMs + offset * periodSeconds * 1000,
      periodSeconds,
    );
    if (constantTimeEqual(code, cleaned)) {
      return true;
    }
  }
  return false;
}

// --- KeyStore Interface (Web + Tauri OS Keychain Stub) ---

export interface KeyStore {
  readonly backendName: string;
  getWrappedDek(): Promise<WrappedDekEnvelope | null>;
  setWrappedDek(envelope: WrappedDekEnvelope): Promise<void>;
  clear(): Promise<void>;
}

const DEFAULT_WEB_KEYSTORE_KEY = 'saltrack.wrapped_dek.v1';

/** Web implementation using localStorage with automatic in-memory fallback (e.g., SSR/tests). */
export class WebKeyStore implements KeyStore {
  readonly backendName = 'Web localStorage (Wrapped DEK Envelope)';
  private memoryFallback: string | null = null;

  constructor(private readonly storageKey: string = DEFAULT_WEB_KEYSTORE_KEY) {}

  async getWrappedDek(): Promise<WrappedDekEnvelope | null> {
    const raw =
      typeof globalThis.localStorage !== 'undefined'
        ? globalThis.localStorage.getItem(this.storageKey)
        : this.memoryFallback;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as WrappedDekEnvelope;
    } catch {
      return null;
    }
  }

  async setWrappedDek(envelope: WrappedDekEnvelope): Promise<void> {
    const serialized = JSON.stringify(envelope);
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(this.storageKey, serialized);
    } else {
      this.memoryFallback = serialized;
    }
  }

  async clear(): Promise<void> {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(this.storageKey);
    } else {
      this.memoryFallback = null;
    }
  }
}

/**
 * Tauri OS Keychain stub (Phase 1.2 Rust IPC integration pending).
 * Target OS stores: Windows Credential Manager (DPAPI), macOS Keychain, Android Keystore,
 * Linux Secret Service (with explicit passphrase prompt fallback when keyring is absent — never crash).
 */
export class TauriKeyStoreStub implements KeyStore {
  readonly backendName =
    'Tauri OS Keychain (Windows DPAPI / macOS Keychain / Android Keystore / Linux Secret Service + Passphrase Fallback)';

  private memorySlot: WrappedDekEnvelope | null = null;

  async getWrappedDek(): Promise<WrappedDekEnvelope | null> {
    return this.memorySlot;
  }

  async setWrappedDek(envelope: WrappedDekEnvelope): Promise<void> {
    this.memorySlot = envelope;
  }

  async clear(): Promise<void> {
    this.memorySlot = null;
  }
}
