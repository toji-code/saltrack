/**
 * Dual Google OAuth 2.0 Adapter (docs/ARCHITECTURE.md §4 & docs/SCOPE.md Pass 9)
 *
 * - Web / PWA: Google Identity Services (GIS) token client using `VITE_GOOGLE_CLIENT_ID`
 *   (with optional runtime `localStorage` override and automatic GSI script loading).
 * - Tauri Desktop / Mobile: Loopback redirect (`http://localhost:<port>`) or custom URI scheme
 *   (`saltrack://`) stub ready for Rust IPC binding.
 */

import { isTauriRuntime } from '../storage';

export const GOOGLE_GSI_SCRIPT_ID = 'google-gsi-script';
export const GOOGLE_GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
export const GOOGLE_CLIENT_ID_STORAGE_KEY = 'saltrack_google_client_id_override';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const GOOGLE_OAUTH_TESTING_NOTICE =
  'Google OAuth Note: While an OAuth consent screen is in "Testing" mode, Google limits usage to 100 test users and expires refresh tokens after 7 days. Before broad public release, complete Google verification (homepage URL, privacy policy URL, authorized domain, and Drive scope justification video).';

export interface OAuthStatus {
  configured: boolean;
  authenticated: boolean;
  platform: 'web' | 'tauri';
  modeDescription: string;
  warning: string | null;
}

export interface OAuthAdapter {
  signIn(): Promise<string>;
  signOut(): Promise<void>;
  getAccessToken(): Promise<string | null>;
  isAuthenticated(): boolean;
  getStatus(): OAuthStatus;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: GisTokenResponse) => void;
      }): GisTokenClient;
      revoke(token: string, done?: () => void): void;
    };
  };
}

export function getEnvGoogleClientId(): string | null {
  const raw = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getStoredGoogleClientIdOverride(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY) ?? '';
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function setStoredGoogleClientIdOverride(clientId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const trimmed = clientId.trim();
    if (trimmed.length === 0) {
      localStorage.removeItem(GOOGLE_CLIENT_ID_STORAGE_KEY);
    } else {
      localStorage.setItem(GOOGLE_CLIENT_ID_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota/privacy-mode errors gracefully
  }
}

export function resolveGoogleClientId(): string | null {
  return getEnvGoogleClientId() ?? getStoredGoogleClientIdOverride();
}

let inFlightGsiPromise: Promise<void> | null = null;

/** Resets the memoized loader promise (used by unit tests). */
export function resetGsiLoaderStateForTests(): void {
  inFlightGsiPromise = null;
}

/**
 * Idempotently loads Google Identity Services (`https://accounts.google.com/gsi/client`).
 * - Resolves immediately if `globalThis.google.accounts.oauth2` is already available.
 * - Reuses an in-flight `<script id="google-gsi-script">` promise when called concurrently.
 * - Rejects with an actionable message on network errors, ad-blockers/Brave Shields, or timeout.
 */
export function ensureGoogleGsiLoaded(timeoutMs = 10_000): Promise<void> {
  const googleGlobal = (globalThis as { google?: GoogleIdentityGlobal }).google;
  if (googleGlobal?.accounts?.oauth2) {
    return Promise.resolve();
  }

  if (inFlightGsiPromise) {
    return inFlightGsiPromise;
  }

  if (typeof document === 'undefined') {
    return Promise.reject(
      new Error('Google Identity Services requires a browser environment with DOM support.'),
    );
  }

  inFlightGsiPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        inFlightGsiPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };

    const timer = setTimeout(() => {
      finish(
        new Error(
          'Timed out loading Google Identity Services (accounts.google.com/gsi/client). Check your internet connection or disable ad-blockers / Brave Shields for this site, then try again.',
        ),
      );
    }, timeoutMs);

    const existing = document.getElementById(GOOGLE_GSI_SCRIPT_ID) as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');

    const handleLoad = () => {
      const loadedGlobal = (globalThis as { google?: GoogleIdentityGlobal }).google;
      if (!loadedGlobal?.accounts?.oauth2) {
        finish(
          new Error(
            'Google Identity Services loaded but oauth2 API is unavailable. Check browser extensions or content blockers and try again.',
          ),
        );
        return;
      }
      finish();
    };

    const handleError = () => {
      finish(
        new Error(
          'Failed to load Google Identity Services (https://accounts.google.com/gsi/client). Check your network connection or disable Brave Shields / ad-blockers for this site, then retry.',
        ),
      );
    };

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });

    if (!existing) {
      script.id = GOOGLE_GSI_SCRIPT_ID;
      script.src = GOOGLE_GSI_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });

  return inFlightGsiPromise;
}

/**
 * Web implementation backed by Google Identity Services (GIS).
 * Prefers `VITE_GOOGLE_CLIENT_ID`, with optional runtime `localStorage` override.
 */
export class GoogleWebOAuthAdapter implements OAuthAdapter {
  private accessToken: string | null = null;
  private expiresAtMs = 0;

  constructor(private readonly explicitClientId?: string | null) {}

  private getEffectiveClientId(): string | null {
    if (this.explicitClientId !== undefined) {
      const trimmed = (this.explicitClientId ?? '').trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return resolveGoogleClientId();
  }

  getStatus(): OAuthStatus {
    const clientId = this.getEffectiveClientId();
    if (!clientId) {
      return {
        configured: false,
        authenticated: false,
        platform: 'web',
        modeDescription: 'Web HTTPS redirect (Google Identity Services)',
        warning:
          'Google OAuth is not configured. Set VITE_GOOGLE_CLIENT_ID in your environment or paste a Web Client ID override below to enable Google Drive cloud backup.',
      };
    }

    return {
      configured: true,
      authenticated: this.isAuthenticated(),
      platform: 'web',
      modeDescription: 'Web HTTPS redirect (Google Identity Services)',
      warning: null,
    };
  }

  isAuthenticated(): boolean {
    return this.accessToken !== null && Date.now() < this.expiresAtMs;
  }

  async getAccessToken(): Promise<string | null> {
    if (!this.isAuthenticated()) return null;
    return this.accessToken;
  }

  async signIn(): Promise<string> {
    const clientId = this.getEffectiveClientId();
    if (!clientId) {
      throw new Error(
        'Missing VITE_GOOGLE_CLIENT_ID. Add your Google OAuth Web Client ID in environment variables or in the Settings override field, then try again.',
      );
    }

    await ensureGoogleGsiLoaded();

    const googleGlobal = (globalThis as { google?: GoogleIdentityGlobal }).google;
    const oauth2 = googleGlobal?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error(
        'Google Identity Services script is not available after loading. Disable ad-blockers / Brave Shields and try again.',
      );
    }

    return new Promise<string>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_DRIVE_SCOPES.join(' '),
        callback: (response) => {
          if (response.error || !response.access_token) {
            reject(
              new Error(response.error_description ?? response.error ?? 'Google OAuth sign-in cancelled.'),
            );
            return;
          }
          this.accessToken = response.access_token;
          const ttlSeconds = response.expires_in ?? 3600;
          this.expiresAtMs = Date.now() + Math.max(60, ttlSeconds - 30) * 1000;
          resolve(response.access_token);
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    });
  }

  async signOut(): Promise<void> {
    const token = this.accessToken;
    this.accessToken = null;
    this.expiresAtMs = 0;

    if (token) {
      const googleGlobal = (globalThis as { google?: GoogleIdentityGlobal }).google;
      googleGlobal?.accounts?.oauth2?.revoke(token);
    }
  }
}

/**
 * Tauri v2 Desktop / Mobile OAuth Adapter Stub.
 * Designed for PKCE loopback redirect (`http://localhost:<port>`) on desktop
 * and custom URI deep-link (`saltrack://oauth/callback`) on mobile via Rust IPC.
 */
export class GoogleDesktopOAuthAdapter implements OAuthAdapter {
  private accessToken: string | null = null;

  getStatus(): OAuthStatus {
    return {
      configured: false,
      authenticated: this.isAuthenticated(),
      platform: 'tauri',
      modeDescription: 'Tauri loopback (http://localhost:<port>) / deep-link (saltrack://)',
      warning:
        'Desktop OAuth PKCE loopback IPC will be bound once Rust/MSVC toolchain is active. Use local .saltrack export/restore in the meantime.',
    };
  }

  isAuthenticated(): boolean {
    return this.accessToken !== null;
  }

  async getAccessToken(): Promise<string | null> {
    return this.accessToken;
  }

  async signIn(): Promise<string> {
    throw new Error(
      'Desktop OAuth loopback IPC (http://localhost:<port> / saltrack://) is pending Rust build integration.',
    );
  }

  async signOut(): Promise<void> {
    this.accessToken = null;
  }
}

let cachedOAuthAdapter: OAuthAdapter | null = null;

export function getOAuthAdapter(): OAuthAdapter {
  if (!cachedOAuthAdapter) {
    cachedOAuthAdapter = isTauriRuntime()
      ? new GoogleDesktopOAuthAdapter()
      : new GoogleWebOAuthAdapter();
  }
  return cachedOAuthAdapter;
}
