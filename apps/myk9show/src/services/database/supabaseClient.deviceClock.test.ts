import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the configured client and the installed auth-js, with a fake Auth server.
vi.unmock('@/services/database/supabaseClient');

import { supabase } from './supabaseClient';
import { deriveDefaultAuthStorageKey } from './persistedAuthUserId';
import { deviceClockAuthStorage } from './deviceClockSession';
import { readPersistedAuthUser } from '@/hooks/authSessionUser';
import { OFFLINE_SESSION_CACHE_TTL_MS } from '@/context/offlineSessionCacheTtl';

const HOUR = 3600;
const DAY_MS = 24 * HOUR * 1000;
const storageKey = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL);

/** Auth stamps `expires_at` from ITS clock, which the device clock may not match. */
const serverNow = new Date('2026-12-26T12:00:00Z').getTime();

let issued = 0;
const authServer = vi.fn<typeof fetch>(async () => {
  issued += 1;
  return Response.json({
    access_token: `access-${issued}`,
    refresh_token: `refresh-${issued}`,
    token_type: 'bearer',
    expires_in: HOUR,
    expires_at: serverNow / 1000 + HOUR,
    user: { id: 'user-1', aud: 'authenticated', app_metadata: {}, user_metadata: {} },
  });
});

const sessionExpiry = async () => (await supabase.auth.getSession()).data.session?.expires_at;

const signIn = () =>
  supabase.auth.signInWithPassword({ email: 'a@example.test', password: 'not-a-real-one' });

const readSessionFiveTimes = async () => {
  for (let i = 0; i < 5; i += 1) await supabase.auth.getSession();
};

describe('sign-in expiry with a wrong device clock (MYK9-3635)', () => {
  beforeAll(async () => {
    await supabase.auth.initialize();
    await supabase.auth.stopAutoRefresh();
  });

  afterAll(async () => {
    await supabase.auth.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    window.localStorage.removeItem(storageKey);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', authServer);
    authServer.mockClear();
  });

  it.each([
    ['45 days ahead', 45 * DAY_MS],
    ['two hours ahead', 2 * HOUR * 1000],
  ])('keeps the fresh sign-in when the device is %s', async (_label, offset) => {
    vi.setSystemTime(serverNow + offset);
    await signIn();
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    expect(await sessionExpiry()).toBe((serverNow + offset) / 1000 + HOUR);
  });

  it.each([
    ['on time', 0],
    ['20 minutes fast', 20 * 60 * 1000],
    ['45 days behind', -45 * DAY_MS],
  ])("keeps Auth's own expiry when the device is %s", async (_label, offset) => {
    vi.setSystemTime(serverNow + offset);
    await signIn();
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    expect(await sessionExpiry()).toBe(serverNow / 1000 + HOUR);
  });

  it('refreshes once when the device clock jumps forward after sign-in', async () => {
    vi.setSystemTime(serverNow);
    await signIn();
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['at once', 0],
    ['half an hour later', 30 * 60 * 1000],
  ])("returns to Auth's expiry when a fast clock is corrected %s", async (_label, later) => {
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await signIn();
    vi.setSystemTime(serverNow + later);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    expect(await sessionExpiry()).toBe(serverNow / 1000 + HOUR);
  });

  it('refreshes when the clock is corrected after the token has really expired', async () => {
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await signIn();
    vi.setSystemTime(serverNow + 2 * HOUR * 1000);
    await supabase.auth.getSession();

    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it('leaves the token alone for a small backward clock correction', async () => {
    const offset = 45 * DAY_MS;
    vi.setSystemTime(serverNow + offset);
    await signIn();
    vi.setSystemTime(serverNow + offset - 30_000);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    expect(await sessionExpiry()).toBe((serverNow + offset) / 1000 + HOUR);
  });

  it('keeps the offline identity window on the corrected clock', async () => {
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await signIn();

    const lastMoment = serverNow + HOUR * 1000 + OFFLINE_SESSION_CACHE_TTL_MS;
    vi.setSystemTime(lastMoment - 1000);
    expect(readPersistedAuthUser()?.id).toBe('user-1');
    vi.setSystemTime(lastMoment + 1000);
    expect(readPersistedAuthUser()).toBeNull();
  });
});

describe('sign-in expiry without localStorage', () => {
  it('still corrects the expiry it holds in memory', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const storage = deviceClockAuthStorage();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(serverNow);
    const session = {
      access_token: 'a',
      expires_in: HOUR,
      expires_at: serverNow / 1000 + 45 * 24 * HOUR,
      server_expires_at: serverNow / 1000 + HOUR,
      device_issued_at: serverNow / 1000 + 45 * 24 * HOUR - HOUR,
    };
    storage.setItem('k', JSON.stringify(session));

    expect(JSON.parse(storage.getItem('k') ?? '{}').expires_at).toBe(serverNow / 1000 + HOUR);
    storage.removeItem('k');
    expect(storage.getItem('k')).toBeNull();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
