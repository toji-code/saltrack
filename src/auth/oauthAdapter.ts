/**
 * Dual Google OAuth 2.0 Adapter (docs/ARCHITECTURE.md §4 & docs/SCOPE.md Pass 9)
 *
 * - Web / PWA: Google Identity Services token client using `VITE_GOOGLE_CLIENT_ID`
 *   (graceful unconfigured state when missing — never crashes).
 * - Tauri Desktop / Mobile: Loopback redirect (`http://localhost:<port>`) or custom URI scheme
 *   (`saltrack://`) stub ready for Rust IPC binding.
 */

import { isTauriRuntime } from '../storage';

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

function getEnvClientId(): string | null {
  const raw = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Web implementation backed by Google Identity Services (GIS).
 * Gracefully reports unconfigured status when `VITE_GOOGLE_CLIENT_ID` is not set.
 */
export class GoogleWebOAuthAdapter implements OAuthAdapter {
  private accessToken: string | null = null;
  private expiresAtMs = 0;

  constructor(private readonly clientId: string | null = getEnvClientId()) {}

  getStatus(): OAuthStatus {
    if (!this.clientId) {
      return {
        configured: false,
        authenticated: false,
        platform: 'web',
        modeDescription: 'Web HTTPS redirect (Google Identity Services)',
        warning:
          'Google OAuth is not configured. Set VITE_GOOGLE_CLIENT_ID in your .env file to enable Google Drive cloud backup.',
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
    if (!this.clientId) {
      throw new Error(
        'Missing VITE_GOOGLE_CLIENT_ID. Add your Google OAuth Web Client ID to .env and reload.',
      );
    }

    const googleGlobal = (globalThis as { google?: GoogleIdentityGlobal }).google;
    const oauth2 = googleGlobal?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error(
        'Google Identity Services script is not loaded yet. Load https://accounts.google.com/gsi/client to sign in on Web.',
      );
    }

    return new Promise<string>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: this.clientId!,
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
