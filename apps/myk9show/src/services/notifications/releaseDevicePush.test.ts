import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({ from: vi.fn(), delete: vi.fn(), eq: vi.fn() }));
const push = vi.hoisted(() => ({
  isPushSupported: vi.fn(),
  lookupExistingSubscription: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));
const closeNotices = vi.hoisted(() => vi.fn());

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  ...push,
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: rows.from } }));
vi.mock('@/utils/venueDisplayNotices', () => ({ closeNoticesExceptHeld: closeNotices }));

import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { useNotificationStore } from '@/store/notificationStore';
import {
  PUSH_RELEASE_STEP_TIMEOUT_MS,
  dropSignedOutDevicePush,
  releaseDevicePushSubscription,
} from './releaseDevicePush';

const ENDPOINT = 'https://push.example.test/this-device';
const subscribed = {
  status: 'subscribed',
  subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } },
};

function storeSession(user: Record<string, unknown>) {
  localStorage.setItem(
    deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''),
    // Long expired on purpose: offline, an expired session is still signed in.
    JSON.stringify({ refresh_token: 'r', expires_at: 1, user })
  );
}

async function settleAfterTimeout(run: () => Promise<void>) {
  vi.useFakeTimers();
  try {
    const done = run();
    await vi.advanceTimersByTimeAsync(PUSH_RELEASE_STEP_TIMEOUT_MS);
    await done;
  } finally {
    vi.useRealTimers();
  }
}

describe('releaseDevicePush', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('navigator', { serviceWorker: {}, onLine: true });
    rows.eq.mockReset().mockResolvedValue({ error: null });
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    closeNotices.mockReset().mockResolvedValue(undefined);
    push.isPushSupported.mockReturnValue(true);
    push.lookupExistingSubscription.mockReset().mockResolvedValue(subscribed);
    push.unsubscribeFromPush.mockReset().mockResolvedValue(true);
    return () => vi.unstubAllGlobals();
  });

  describe('explicit sign-out', () => {
    it('closes shown popups even when there is no subscription', async () => {
      push.lookupExistingSubscription.mockResolvedValue({ status: 'none' });

      await releaseDevicePushSubscription();

      expect(rows.from).not.toHaveBeenCalled();
      expect(closeNotices).toHaveBeenCalled();
    });

    it('still unsubscribes the browser when the row delete never answers', async () => {
      rows.eq.mockReturnValue(new Promise(() => undefined));

      await settleAfterTimeout(releaseDevicePushSubscription);

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    });

    it('finishes when the browser never reports its subscription', async () => {
      push.lookupExistingSubscription.mockReturnValue(new Promise(() => undefined));

      await settleAfterTimeout(releaseDevicePushSubscription);

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    });

    it('never throws when the preference cannot be persisted', async () => {
      const update = vi
        .spyOn(useNotificationStore.getState(), 'updatePreferences')
        .mockImplementation(() => {
          throw new DOMException('full', 'QuotaExceededError');
        });

      await expect(releaseDevicePushSubscription()).resolves.toBeUndefined();

      update.mockRestore();
    });

    it('does nothing on a device that cannot do push', async () => {
      push.isPushSupported.mockReturnValue(false);

      await releaseDevicePushSubscription();

      expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
    });
  });

  describe('signed-out check', () => {
    it('unsubscribes a leftover subscription and tries again after a failure', async () => {
      push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));

      await dropSignedOutDevicePush();
      await dropSignedOutDevicePush();

      expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(2);
      expect(closeNotices).toHaveBeenCalled();
    });

    it('treats a passcode (anonymous) session as signed out', async () => {
      storeSession({ id: 'anon', is_anonymous: true });

      await dropSignedOutDevicePush();

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    });

    it('leaves a signed-in account alone, expired token included', async () => {
      storeSession({ id: 'user-a' });

      await dropSignedOutDevicePush({ signedOutNow: true });

      expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
      expect(closeNotices).not.toHaveBeenCalled();
    });

    it('closes popups on a sign-out event, not on an ordinary start', async () => {
      push.lookupExistingSubscription.mockResolvedValue({ status: 'none' });

      await dropSignedOutDevicePush();
      expect(closeNotices).not.toHaveBeenCalled();

      await dropSignedOutDevicePush({ signedOutNow: true });
      expect(closeNotices).toHaveBeenCalled();
    });
  });
});
