import { testJwt } from '@/features/step-up/stepUpTestTokens';
import { clearPendingLink, startPendingLink } from '@/features/auth/pendingLinkSignIn';
import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { saveRbacPermissionsCache } from '@/context/rbacPermissionsCache';
import type { UserPermissionsResponse } from '@/types/rbac-types';
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { OFFLINE_SESSION_CACHE_TTL_MS } from '@/context/offlineSessionCacheTtl';
import {
  isNetworkClassAuthError,
  readPersistedAuthUser,
  resolveGetSessionUser,
  resolveSessionUser,
} from './authSessionUser';

const KEY = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');

function persist(value: unknown) {
  window.localStorage.setItem(KEY, typeof value === 'string' ? value : JSON.stringify(value));
}

const stored = {
  access_token: 'a',
  refresh_token: 'r',
  expires_at: Math.floor(Date.now() / 1000) - 3_600,
  user: { id: 'u-1', email: 'x@example.com' },
};

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('readPersistedAuthUser', () => {
  it('returns the stored session user', () => {
    persist(stored);
    expect(readPersistedAuthUser()?.id).toBe('u-1');
  });

  it.each([
    ['nothing stored', undefined],
    ['unparseable', 'not json'],
    ['no user', { ...stored, user: null }],
    ['user without an id', { ...stored, user: { email: 'x' } }],
    ['no refresh token', { ...stored, refresh_token: '' }],
  ])('returns null for %s', (_label, value) => {
    if (value !== undefined) persist(value);
    expect(readPersistedAuthUser()).toBeNull();
  });
});

describe('readPersistedAuthUser bound', () => {
  const expiredAgo = (ms: number) => Math.floor((Date.now() - ms) / 1000);

  it('still resolves just inside the saved-permissions window', () => {
    persist({ ...stored, expires_at: expiredAgo(OFFLINE_SESSION_CACHE_TTL_MS - 60_000) });
    expect(readPersistedAuthUser()?.id).toBe('u-1');
  });

  it('stops once identity would outlive the saved permissions', () => {
    persist({ ...stored, expires_at: expiredAgo(OFFLINE_SESSION_CACHE_TTL_MS + 60_000) });
    expect(readPersistedAuthUser()).toBeNull();
  });

  it('is null when the session has no expires_at', () => {
    persist({ ...stored, expires_at: undefined });
    expect(readPersistedAuthUser()).toBeNull();
  });
});

// MYK9-3639: `expires_at` is the server's time; a device set far ahead reads it as long past.
describe('readPersistedAuthUser on a device clock far ahead', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const roles = {
    roles: [],
    permissions: [],
    effectivePermissions: [],
    effectivePermissionScopes: [],
  } as unknown as UserPermissionsResponse;
  const rolesKey = 'myk9show:rbac-cache:u-1';

  /** Signed in at the true time, on a device set `aheadMs` fast. */
  function signInOnFastClock(aheadMs: number) {
    const serverExpiresAt = Math.floor(Date.now() / 1000) + 3_600;
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + aheadMs);
    persist({ ...stored, expires_at: serverExpiresAt });
    saveRbacPermissionsCache('u-1', roles);
  }

  it('keeps the user for as long as the roles saved on this device', () => {
    signInOnFastClock(45 * DAY);
    vi.setSystemTime(Date.now() + OFFLINE_SESSION_CACHE_TTL_MS - 60_000);
    expect(readPersistedAuthUser()?.id).toBe('u-1');
  });

  it('ends with the saved roles', () => {
    signInOnFastClock(45 * DAY);
    vi.setSystemTime(Date.now() + OFFLINE_SESSION_CACHE_TTL_MS + 60_000);
    expect(readPersistedAuthUser()).toBeNull();
  });

  it("does not use another account's saved roles", () => {
    signInOnFastClock(45 * DAY);
    persist({ ...stored, user: { id: 'u-2' } });
    expect(readPersistedAuthUser()).toBeNull();
  });

  it('leaves the saved roles in place when they cannot vouch for the user', () => {
    signInOnFastClock(45 * DAY);
    // A clock set wildly wrong for a moment must not cost the offline copy.
    vi.setSystemTime(Date.now() + 400 * DAY);
    expect(readPersistedAuthUser()).toBeNull();
    expect(window.localStorage.getItem(rolesKey)).not.toBeNull();
  });
});

describe('resolveGetSessionUser', () => {
  it('keeps the persisted user for a network-class error and for a null with no error', () => {
    persist(stored);
    const offline = new AuthRetryableFetchError('Failed to fetch', 0);
    expect(resolveGetSessionUser(null, offline)?.id).toBe('u-1');
    expect(resolveGetSessionUser(null, null)?.id).toBe('u-1');
  });

  it('does not fall back for a definitive auth error', () => {
    persist(stored);
    expect(resolveGetSessionUser(null, new Error('invalid_grant'))).toBeNull();
  });

  it('classifies network errors', () => {
    expect(isNetworkClassAuthError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkClassAuthError(new Error('boom'))).toBe(false);
  });
});

describe('resolveSessionUser', () => {
  const live = { user: { id: 'live' } } as Session;

  it('prefers the live session', () => {
    persist(stored);
    expect(resolveSessionUser('TOKEN_REFRESHED', live)?.id).toBe('live');
  });

  it.each(['INITIAL_SESSION', 'GET_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED'] as const)(
    'a null session on %s keeps the persisted user (a refresh that failed, not a sign-out)',
    event => {
      persist(stored);
      expect(resolveSessionUser(event, null)?.id).toBe('u-1');
    }
  );

  it('SIGNED_OUT is definitive even if storage still holds a session', () => {
    persist(stored);
    expect(resolveSessionUser('SIGNED_OUT', null)).toBeNull();
  });

  it('is null when nothing is persisted', () => {
    expect(resolveSessionUser('INITIAL_SESSION', null)).toBeNull();
  });
});

// MYK9-3836: an offline reopen must not show an account whose unused link has run out.
describe('readPersistedAuthUser and a run-out link sign-in', () => {
  const key = 'sb-test-auth-token';
  const now = Math.floor(Date.now() / 1000);
  const storage = {
    getItem: () =>
      JSON.stringify({
        access_token: testJwt('u1', 0, '', 'otp', 's-link'),
        refresh_token: 'r',
        expires_at: now - 60,
        user: { id: 'u1' },
      }),
  };
  const link = (sessionId: string, minutesAgo: number) =>
    startPendingLink({
      sessionId,
      verifiedAt: Date.now() - minutesAgo * 60_000,
      screen: '/reset-password',
    });
  afterEach(() => {
    clearPendingLink();
  });

  // A live answer from auth-js must not show it either, while sign-out is still running.
  it('is nobody for a live session once the link has run out', () => {
    link('s-link', 16);
    const session = {
      access_token: testJwt('u1', 0, '', 'otp', 's-link'),
      user: { id: 'u1' },
    } as unknown as Session;
    expect(resolveSessionUser('INITIAL_SESSION', session)).toBeNull();
    expect(resolveGetSessionUser(session, null)).toBeNull();
  });

  it('is nobody once the link has run out', () => {
    link('s-link', 16);
    expect(readPersistedAuthUser(storage, key)).toBeNull();
  });

  it.each([
    ['the link is still open', 's-link', 1],
    ['the record is for another sign-in', 's-other', 16],
  ])('is the stored user while %s', (_when, sessionId, minutesAgo) => {
    link(sessionId, minutesAgo);
    expect(readPersistedAuthUser(storage, key)?.id).toBe('u1');
  });
});
