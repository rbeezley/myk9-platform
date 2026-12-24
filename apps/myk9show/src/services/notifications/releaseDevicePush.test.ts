import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({
  from: vi.fn(),
  delete: vi.fn(),
  eq: vi.fn(),
  eqUser: vi.fn(),
  select: vi.fn(),
  rpc: vi.fn(),
}));
const push = vi.hoisted(() => ({
  isPushSupported: vi.fn(),
  lookupExistingSubscription: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));
const closeNotices = vi.hoisted(() => vi.fn());
const marker = vi.hoisted(() => vi.fn());

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  ...push,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: rows.from, rpc: rows.rpc },
}));
vi.mock('@/utils/pushSignedOutMarker', () => ({ setPushSignedOut: marker }));
vi.mock('@/utils/venueDisplayNotices', () => ({ closeNoticesExceptHeld: closeNotices }));

import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { useNotificationStore } from '@/store/notificationStore';
import {
  PUSH_RELEASE_STEP_TIMEOUT_MS,
  claimDevicePush,
  deleteDevicePushRow,
  dropStaleDevicePush,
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

async function settleAfterTimeout(run: () => Promise<unknown>) {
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
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { getRegistration: async () => ({}) },
    });
    rows.rpc.mockReset().mockResolvedValue({ error: null });
    rows.select.mockReset().mockResolvedValue({ data: [{ id: 'row' }], error: null });
    rows.eqUser.mockReset().mockReturnValue({ select: rows.select });
    rows.eq.mockReset().mockReturnValue({ eq: rows.eqUser });
    marker.mockReset().mockResolvedValue(undefined);
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    closeNotices.mockReset().mockResolvedValue(undefined);
    push.isPushSupported.mockReturnValue(true);
    push.lookupExistingSubscription.mockReset().mockResolvedValue(subscribed);
    push.unsubscribeFromPush.mockReset().mockResolvedValue(true);
    return () => vi.unstubAllGlobals();
  });

  describe('explicit sign-out', () => {
    it("deletes this account's row and leaves the browser until signed out", async () => {
      storeSession({ id: 'user-a' });

      await deleteDevicePushRow();

      expect(rows.eq).toHaveBeenCalledWith('endpoint', ENDPOINT);
      expect(rows.eqUser).toHaveBeenCalledWith('user_id', 'user-a');
      expect(marker).toHaveBeenCalledWith(true);
      expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
    });

    it('can undo the delete for the account still signed in', async () => {
      storeSession({ id: 'user-a' });
      const restore = await deleteDevicePushRow();

      await restore();

      expect(marker).toHaveBeenLastCalledWith(false);
      expect(rows.rpc).toHaveBeenCalledWith(
        'claim_my_push_subscription',
        expect.objectContaining({ p_endpoint: ENDPOINT })
      );
    });

    it('claims nothing on undo when no row was deleted', async () => {
      storeSession({ id: 'user-a' });
      rows.select.mockResolvedValue({ data: [], error: null });
      const restore = await deleteDevicePushRow();

      await restore();

      expect(rows.rpc).not.toHaveBeenCalled();
    });

    it('restores after a delete that never answered, since it may have landed', async () => {
      storeSession({ id: 'user-a' });
      rows.select.mockReturnValue(new Promise(() => undefined));
      let restore: () => Promise<void> = async () => undefined;

      await settleAfterTimeout(async () => {
        restore = await deleteDevicePushRow();
      });
      await restore();

      expect(rows.rpc).toHaveBeenCalled();
    });

    it('asks nothing of a browser with no service worker', async () => {
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => undefined } });

      await deleteDevicePushRow();
      await dropStaleDevicePush({ signedOutNow: true });

      expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
      expect(closeNotices).not.toHaveBeenCalled();
    });
  });

  describe('ownership check', () => {
    it('unsubscribes a leftover subscription and tries again after a failure', async () => {
      push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));

      await dropStaleDevicePush();
      await dropStaleDevicePush();

      expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(2);
      expect(closeNotices).toHaveBeenCalled();
    });

    it('treats a passcode (anonymous) session as signed out', async () => {
      storeSession({ id: 'anon', is_anonymous: true });

      await dropStaleDevicePush();

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    });

    it('leaves the claimant alone, expired token included', async () => {
      storeSession({ id: 'user-a' });
      await claimDevicePush('user-a', subscribed.subscription);

      await dropStaleDevicePush({ signedOutNow: true });

      expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
      expect(closeNotices).not.toHaveBeenCalled();
    });

    it("drops another account's subscription", async () => {
      storeSession({ id: 'user-a' });
      await claimDevicePush('user-a', subscribed.subscription);
      storeSession({ id: 'user-b' });

      await dropStaleDevicePush();

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    });

    it('leaves a subscription with no recorded claimant to the signed-in account', async () => {
      storeSession({ id: 'user-a' });

      await dropStaleDevicePush();

      expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
    });

    it('hides private text while signed out, until the claimant is back', async () => {
      storeSession({ id: 'user-a' });
      await claimDevicePush('user-a', subscribed.subscription);
      localStorage.removeItem(deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''));

      await dropStaleDevicePush();
      expect(marker).toHaveBeenLastCalledWith(true);

      storeSession({ id: 'user-a' });
      await dropStaleDevicePush();
      expect(marker).toHaveBeenLastCalledWith(false);
    });

    it('hides private text for an account that is not the claimant', async () => {
      storeSession({ id: 'user-a' });
      await claimDevicePush('user-a', subscribed.subscription);
      storeSession({ id: 'user-b' });
      push.unsubscribeFromPush.mockRejectedValue(new Error('stuck'));

      await dropStaleDevicePush();

      expect(marker).toHaveBeenLastCalledWith(true);
    });

    it('ignores a claim that answers after sign-out started', async () => {
      storeSession({ id: 'user-a' });
      let answer: (value: { error: null }) => void = () => undefined;
      rows.rpc.mockReturnValue(new Promise(resolve => (answer = resolve)));
      const claim = claimDevicePush('user-a', subscribed.subscription);

      await deleteDevicePushRow();
      answer({ error: null });
      await claim;

      expect(marker).toHaveBeenLastCalledWith(true);
    });

    it('closes popups on a sign-out, not on an ordinary start', async () => {
      push.lookupExistingSubscription.mockResolvedValue({ status: 'none' });

      await dropStaleDevicePush();
      expect(closeNotices).not.toHaveBeenCalled();

      await dropStaleDevicePush({ signedOutNow: true });
      expect(closeNotices).toHaveBeenCalled();
    });

    it('never throws when the preference cannot be persisted', async () => {
      const update = vi
        .spyOn(useNotificationStore.getState(), 'updatePreferences')
        .mockImplementation(() => {
          throw new DOMException('full', 'QuotaExceededError');
        });

      await expect(dropStaleDevicePush()).resolves.toBeUndefined();

      update.mockRestore();
    });
  });
});
