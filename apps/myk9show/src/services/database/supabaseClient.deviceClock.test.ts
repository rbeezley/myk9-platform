import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the configured client and the installed auth-js, with a fake Auth server.
vi.unmock('@/services/database/supabaseClient');

import { supabase } from './supabaseClient';
import { deriveDefaultAuthStorageKey } from './persistedAuthUserId';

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
    ['45 days behind', -45 * DAY_MS],
  ])('keeps the fresh sign-in when the device is %s', async (_label, offset) => {
    vi.setSystemTime(serverNow + offset);
    await signIn();
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
    const { data } = await supabase.auth.getSession();
    expect(data.session?.expires_at).toBe((serverNow + offset) / 1000 + HOUR);
  });

  it('refreshes once when the device clock jumps forward after sign-in', async () => {
    vi.setSystemTime(serverNow);
    await signIn();
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(2);
  });

  it('refreshes once when a fast clock is corrected after sign-in', async () => {
    vi.setSystemTime(serverNow + 45 * DAY_MS);
    await signIn();
    vi.setSystemTime(serverNow);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(2);
    const { data } = await supabase.auth.getSession();
    expect(data.session?.expires_at).toBe(serverNow / 1000 + HOUR);
  });

  it('leaves the token alone for a small backward clock correction', async () => {
    vi.setSystemTime(serverNow);
    await signIn();
    vi.setSystemTime(serverNow - 30_000);
    await readSessionFiveTimes();

    expect(authServer).toHaveBeenCalledTimes(1);
  });
});
