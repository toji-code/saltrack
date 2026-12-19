import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GOOGLE_GSI_SCRIPT_ID,
  GOOGLE_GSI_SCRIPT_SRC,
  GoogleWebOAuthAdapter,
  ensureGoogleGsiLoaded,
  resetGsiLoaderStateForTests,
} from './oauthAdapter';

interface MockScriptElement {
  id: string;
  src: string;
  async: boolean;
  defer: boolean;
  listeners: Record<string, (() => void)[]>;
  addEventListener: (event: string, cb: () => void) => void;
  dispatch: (event: string) => void;
}

function createMockDocument() {
  const byId = new Map<string, MockScriptElement>();
  const appended: MockScriptElement[] = [];

  const doc = {
    getElementById(id: string) {
      return byId.get(id) ?? null;
    },
    createElement(): MockScriptElement {
      const el: MockScriptElement = {
        id: '',
        src: '',
        async: false,
        defer: false,
        listeners: {},
        addEventListener(event, cb) {
          el.listeners[event] = el.listeners[event] ?? [];
          el.listeners[event]!.push(cb);
        },
        dispatch(event) {
          for (const cb of el.listeners[event] ?? []) {
            cb();
          }
        },
      };
      return el;
    },
    head: {
      appendChild(el: MockScriptElement) {
        appended.push(el);
        if (el.id) byId.set(el.id, el);
        return el;
      },
    },
  };

  return { doc, appended };
}

describe('GoogleWebOAuthAdapter & ensureGoogleGsiLoaded', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalGoogle = (globalThis as { google?: unknown }).google;

  beforeEach(() => {
    resetGsiLoaderStateForTests();
    delete (globalThis as { google?: unknown }).google;
  });

  afterEach(() => {
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
    if (originalGoogle === undefined) {
      delete (globalThis as { google?: unknown }).google;
    } else {
      (globalThis as { google?: unknown }).google = originalGoogle;
    }
    resetGsiLoaderStateForTests();
    vi.restoreAllMocks();
  });

  it('reports unconfigured status and fails signIn cleanly when Client ID is missing', async () => {
    const adapter = new GoogleWebOAuthAdapter(null);
    const status = adapter.getStatus();
    expect(status.configured).toBe(false);
    expect(status.authenticated).toBe(false);
    expect(status.warning).toMatch(/VITE_GOOGLE_CLIENT_ID/i);
    await expect(adapter.signIn()).rejects.toThrow(/VITE_GOOGLE_CLIENT_ID/i);
  });

  it('injects the GSI script once when called concurrently and resolves on load', async () => {
    const { doc, appended } = createMockDocument();
    (globalThis as { document?: unknown }).document = doc;

    const p1 = ensureGoogleGsiLoaded(5000);
    const p2 = ensureGoogleGsiLoaded(5000);

    expect(appended).toHaveLength(1);
    const script = appended[0]!;
    expect(script.id).toBe(GOOGLE_GSI_SCRIPT_ID);
    expect(script.src).toBe(GOOGLE_GSI_SCRIPT_SRC);
    expect(script.async).toBe(true);
    expect(script.defer).toBe(true);

    // Simulate Google script populating globalThis.google.accounts.oauth2
    (globalThis as { google?: unknown }).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn(),
          revoke: vi.fn(),
        },
      },
    };
    script.dispatch('load');

    await Promise.all([p1, p2]);
    // Subsequent call resolves immediately without injecting another script
    await ensureGoogleGsiLoaded(5000);
    expect(appended).toHaveLength(1);
  });

  it('rejects cleanly with an actionable message on script error / ad-blocker', async () => {
    const { doc, appended } = createMockDocument();
    (globalThis as { document?: unknown }).document = doc;

    const loadPromise = ensureGoogleGsiLoaded(5000);
    expect(appended).toHaveLength(1);
    appended[0]!.dispatch('error');

    await expect(loadPromise).rejects.toThrow(/Brave Shields|ad-blockers/i);
  });
});
