/**
 * MYK9-2814: a judge's phone reopened offline past the sign-in expiry sat on a skeleton for about
 * 45 seconds. The cause: auth-js's initialize retries the token refresh with a doubling backoff
 * (200 ms, 400 ms, ... 12.8 s) until 30 s would pass, about 25 s in all, and both `getSession()`
 * and the INITIAL_SESSION notification wait for it. `useAuth` stayed `loading` until then, and
 * AuthContext's ProtectedRoute shows its skeleton while `loading`.
 *
 * Runs `useAuth` against a REAL supabase-js client with only `fetch` replaced, as
 * useAuth.offlineRefreshExpiry.test.ts does, so the wait is auth-js's own.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useAuth } from '@/hooks/useAuth';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';

const currentClient = vi.hoisted(() => ({
  value: undefined as unknown as SupabaseClient,
}));

vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return currentClient.value;
  },
  default: undefined,
}));

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { clearCachedHideCounts: vi.fn().mockResolvedValue(undefined) },
}));

const STORAGE_KEY = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
const SEVENTY_MINUTES_S = 70 * 60;

function seedExpiredJudgeSession() {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      access_token: 'seed-access-token',
      refresh_token: 'seed-refresh-token',
      // Signed in, then offline for 70 minutes: 10 minutes past the 1-hour token.
      expires_at: Math.floor(Date.now() / 1000) + 3600 - SEVENTY_MINUTES_S,
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: 'judge-1',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'judge@example.com',
        is_anonymous: false,
        app_metadata: { provider: 'email' },
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    })
  );
}

function buildOfflineClient() {
  const fetchSpy = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  const client = createClient('https://test-project.supabase.co', 'test-anon-key', {
    auth: {
      storage: window.localStorage,
      storageKey: STORAGE_KEY,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: fetchSpy as unknown as typeof fetch },
  });
  return { client, fetchSpy };
}

function setBrowserOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
}

describe('useAuth: cold start offline past the sign-in expiry (MYK9-2814)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(async () => {
    await currentClient.value?.auth.stopAutoRefresh();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('resolves the saved user at once, without waiting on the token refresh', async () => {
    setBrowserOnline(false);
    seedExpiredJudgeSession();
    const { client } = buildOfflineClient();
    currentClient.value = client;

    const { result } = renderHook(() => useAuth());
    // One tick, nowhere near the ~25 s the refresh backoff takes.
    await vi.advanceTimersByTimeAsync(0);

    expect(result.current.loading).toBe(false);
    expect(result.current.user?.id).toBe('judge-1');
  });

  it('keeps the same user object when auth-js answers late with the same saved user', async () => {
    setBrowserOnline(false);
    seedExpiredJudgeSession();
    const { client, fetchSpy } = buildOfflineClient();
    currentClient.value = client;

    const { result } = renderHook(() => useAuth());
    await vi.advanceTimersByTimeAsync(0);
    const shownAtStart = result.current.user;

    await vi.advanceTimersByTimeAsync(35_000);

    // The refresh did run in the background and failed; nothing waited on it.
    expect(fetchSpy).toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.user).toBe(shownAtStart);
  });

  it('with the browser online, the start still waits for auth-js (the link may be up)', async () => {
    setBrowserOnline(true);
    seedExpiredJudgeSession();
    const { client } = buildOfflineClient();
    currentClient.value = client;

    const { result } = renderHook(() => useAuth());
    await vi.advanceTimersByTimeAsync(1_000);
    expect(result.current.loading).toBe(true);

    await vi.advanceTimersByTimeAsync(35_000);
    await vi.waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user?.id).toBe('judge-1');
  });

  it('offline with no saved session, there is no one to show and auth-js answers as before', async () => {
    setBrowserOnline(false);
    const { client } = buildOfflineClient();
    currentClient.value = client;

    const { result } = renderHook(() => useAuth());
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });
});
