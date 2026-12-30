import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({ from: vi.fn(), delete: vi.fn(), eq: vi.fn() }));
const push = vi.hoisted(() => ({
  isPushSupported: vi.fn(),
  lookupExistingSubscription: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  ...push,
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: rows.from } }));

import { useNotificationStore } from '@/store/notificationStore';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import {
  PUSH_RELEASE_STEP_TIMEOUT_MS,
  deleteDevicePushRow,
  dropSignedOutDevicePush,
  isDevicePushOn,
} from './releaseDevicePush';
import { readRingAlertsOff } from './ringAlertsOffNotice';

const ENDPOINT = 'https://push.example.test/this-device';

function storeSession(user: Record<string, unknown>) {
  localStorage.setItem(
    deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''),
    JSON.stringify({ expires_at: 1, user })
  );
}

const notice = { close: vi.fn() };

describe('releaseDevicePush', () => {
  beforeEach(() => {
    localStorage.clear();
    useNotificationStore.getState().updatePreferences({ pushEnabled: true });
    notice.close.mockReset();
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: async () => ({ getNotifications: async () => [notice] }),
      },
    });
    rows.eq.mockReset().mockResolvedValue({ error: null });
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    push.isPushSupported.mockReturnValue(true);
    push.lookupExistingSubscription.mockReset().mockResolvedValue({
      status: 'subscribed',
      subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } },
    });
    push.unsubscribeFromPush.mockReset().mockResolvedValue(true);
    return () => vi.unstubAllGlobals();
  });

  it('records an expired sign-in when alerts were on (MYK9-3817)', async () => {
    await dropSignedOutDevicePush();
    expect(readRingAlertsOff()).toBe('ended');
  });

  it('leaves a sign-out the person chose as theirs', async () => {
    await deleteDevicePushRow();
    await dropSignedOutDevicePush();
    expect(readRingAlertsOff()).toBe('tell');
  });

  it('records nothing when alerts were off', async () => {
    push.lookupExistingSubscription.mockResolvedValue({ status: 'none' });
    await deleteDevicePushRow();
    await dropSignedOutDevicePush();
    expect(readRingAlertsOff()).toBeNull();
  });

  it('says nothing when a subscription is left but alerts were off (MYK9-3817)', async () => {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
    await expect(isDevicePushOn()).resolves.toBe(false);
    await deleteDevicePushRow();
    await dropSignedOutDevicePush();
    expect(readRingAlertsOff()).toBeNull();
    expect(push.unsubscribeFromPush).toHaveBeenCalled();
  });

  it('reads the setting another tab just saved, not this tab’s copy (MYK9-3817)', async () => {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
    localStorage.setItem(
      'myk9-notification-preferences',
      JSON.stringify({ state: { preferences: { pushEnabled: true } } })
    );
    await expect(isDevicePushOn()).resolves.toBe(true);
  });

  it('finishes when the row delete never answers', async () => {
    vi.useFakeTimers();
    try {
      rows.eq.mockReturnValue(new Promise(() => undefined));
      const done = deleteDevicePushRow();
      await vi.advanceTimersByTimeAsync(PUSH_RELEASE_STEP_TIMEOUT_MS);
      await expect(done).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries the unsubscribe again on a later call after a failure', async () => {
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));

    await dropSignedOutDevicePush();
    await dropSignedOutDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(2);
  });

  it('leaves a signed-in account alone, expired token included', async () => {
    storeSession({ id: 'user-a' });

    await dropSignedOutDevicePush();

    expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
  });

  it('treats a passcode (anonymous) session as signed out', async () => {
    storeSession({ id: 'anon', is_anonymous: true });

    await dropSignedOutDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalled();
  });

  it('asks nothing of a browser with no service worker', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => undefined } });

    await deleteDevicePushRow();
    await dropSignedOutDevicePush();

    expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
  });

  it('survives a browser that refuses access to the service worker', async () => {
    vi.stubGlobal('navigator', {
      get serviceWorker(): never {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    await expect(dropSignedOutDevicePush()).resolves.toBeUndefined();
  });

  it('closes popups already on screen at sign-out', async () => {
    await dropSignedOutDevicePush();

    expect(notice.close).toHaveBeenCalled();
  });

  it('leaves popups alone while an account is signed in', async () => {
    storeSession({ id: 'user-a' });

    await dropSignedOutDevicePush();

    expect(notice.close).not.toHaveBeenCalled();
  });

  it('closes a popup that arrived while the browser was unsubscribing', async () => {
    const late = { close: vi.fn() };
    const shown = [notice];
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistration: async () => ({ getNotifications: async () => shown }) },
    });
    push.unsubscribeFromPush.mockImplementation(async () => {
      shown.push(late);
      return true;
    });

    await dropSignedOutDevicePush();

    expect(late.close).toHaveBeenCalled();
  });

  it('runs one cleanup for callers that overlap', async () => {
    await Promise.all([dropSignedOutDevicePush(), dropSignedOutDevicePush()]);

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(1);
  });
});
