import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the configured client and the installed auth-js, with a fake Auth server.
vi.unmock('@/services/database/supabaseClient');

import { supabase } from './supabaseClient';
import { deriveDefaultAuthStorageKey } from './persistedAuthUserId';
import { deviceClockAuthStorage } from './deviceClockSession';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const storageKey = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL);

/** Auth stamps `expires_at` from ITS clock, which the device clock may not match. */
const serverNow = new Date('2026-12-26T12:00:00Z').getTime();
const serverExpiresAt = (serverNow + HOUR_MS) / 1000;

let issued = 0;
const authServer = vi.fn<typeof fetch>(async () => {
  issued += 1;
  return Response.json({
    access_token: `access-${issued}`,
    refresh_token: `refresh-${issued}`,
    token_type: 'bearer',
    expires_in: HOUR_MS / 1000,
    expires_at: serverExpiresAt,
    user: { id: 'user-1', aud: 'authenticated', app_metadata: {}, user_metadata: {} },
  });
});

const signIn = () =>
  supabase.auth.signInWithPassword({ email: 'a@example.test', password: 'not-a-real-one' });

const readSessionFiveTimes = async () => {
  for (let i = 0; i < 5; i += 1) await supabase.auth.getSession();
};

const stored = () => JSON.parse(window.localStorage.getItem(storageKey) ?? '{}');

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
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    vi.stubGlobal('fetch', authServer);
    authServer.mockClear();
  });

  it.each([
    ['on time', 0],
    ['two hours ahead', 2 * HOUR_MS],
    ['45 days ahead', 45 * DAY_MS],
    ['45 days behind', -45 * DAY_MS],
  ])('keeps a fresh sign-in, stored as Auth sent it, on a device %s', async (_label, offset) => {
    vi.setSystemTime(serverNow + offset);
    await signIn();
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    expect(stored().expires_at).toBe(serverExpiresAt);
  });

  it.each([
    ['on time', 0],
    ['45 days ahead', 45 * DAY_MS],
    ['one hour behind', -HOUR_MS],
  ])('refreshes when the token has lived its hour, on a device %s', async (_label, offset) => {
    vi.setSystemTime(serverNow + offset);
    await signIn();
    vi.advanceTimersByTime(HOUR_MS - 60_000);
    await supabase.auth.getSession();

    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it('counts time the monotonic clock missed while the device slept', async () => {
    vi.setSystemTime(serverNow);
    await signIn();
    vi.setSystemTime(serverNow + HOUR_MS);
    await supabase.auth.getSession();

    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it('still expires on time after the device clock is corrected', async () => {
    vi.setSystemTime(serverNow + HOUR_MS);
    await signIn();
    vi.advanceTimersByTime(10 * 60_000);
    vi.setSystemTime(serverNow + 10 * 60_000);
    await readSessionFiveTimes();
    expect(authServer).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(50 * 60_000);
    await supabase.auth.getSession();
    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it('stores Auth expiry again when auth-js re-saves a session it read back', async () => {
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await signIn();
    const { data } = await supabase.auth.getSession();
    const storage = deviceClockAuthStorage();
    storage.setItem(storageKey, JSON.stringify(data.session));

    expect(stored().expires_at).toBe(serverExpiresAt);
  });

  it.each([
    ['learns of a token another tab fetched', 0, true],
    ['counts a token from when another tab got it, however late the news', 60 * 60_000, false],
  ])('%s', async (_label, delivery, isFresh) => {
    const arrivedAt = serverNow + 45 * DAY_MS;
    vi.setSystemTime(arrivedAt + delivery);
    const token = {
      access_token: `other-tab-${delivery}`,
      expires_in: 3600,
      expires_at: serverExpiresAt,
    };
    const otherTab = new BroadcastChannel('myk9:auth-token-arrivals');
    otherTab.postMessage({ ...token, arrivedAt });
    window.localStorage.setItem(storageKey, JSON.stringify(token));
    const expiresIn = () =>
      JSON.parse(deviceClockAuthStorage().getItem(storageKey) ?? '{}').expires_at -
      Date.now() / 1000;

    // Until the news arrives it reads as stored, which is 45 days past on this device.
    await vi.waitFor(() => expect(expiresIn()).toBeGreaterThan(-DAY_MS / 1000));
    expect(expiresIn()).toBeCloseTo(isFresh ? 3600 : 0, 0);
    otherTab.close();
  });

  it('keeps the session in memory when the browser blocks storage', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const storage = deviceClockAuthStorage();
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
    storage.removeItem('k');
    expect(storage.getItem('k')).toBeNull();
    blocked.mockRestore();
  });
});
