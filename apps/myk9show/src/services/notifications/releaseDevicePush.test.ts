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
import {
  PUSH_RELEASE_STEP_TIMEOUT_MS,
  releaseDevicePushSubscription,
  releasePendingDevicePush,
} from './releaseDevicePush';

const ENDPOINT = 'https://push.example.test/this-device';
const subscribed = {
  status: 'subscribed',
  subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } },
};

describe('releaseDevicePush', () => {
  beforeEach(() => {
    localStorage.clear();
    rows.eq.mockReset().mockResolvedValue({ error: null });
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    push.isPushSupported.mockReturnValue(true);
    push.lookupExistingSubscription.mockReset().mockResolvedValue(subscribed);
    push.unsubscribeFromPush.mockReset().mockResolvedValue(true);
  });

  it('has nothing to retry after a completed release', async () => {
    await releaseDevicePushSubscription();
    push.lookupExistingSubscription.mockClear();

    await releasePendingDevicePush();

    expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
  });

  it('retries on the next start when the browser unsubscribe failed', async () => {
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));
    await releaseDevicePushSubscription();

    await releasePendingDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(2);
  });

  it('retries when the browser could not report its subscription', async () => {
    push.lookupExistingSubscription.mockResolvedValueOnce({ status: 'unavailable' });
    await releaseDevicePushSubscription();

    await releasePendingDevicePush();

    expect(rows.eq).toHaveBeenCalledWith('endpoint', ENDPOINT);
    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(1);
  });

  it('still unsubscribes the browser when the row delete never answers', async () => {
    vi.useFakeTimers();
    try {
      rows.eq.mockReturnValue(new Promise(() => undefined));
      const released = releaseDevicePushSubscription();

      await vi.advanceTimersByTimeAsync(PUSH_RELEASE_STEP_TIMEOUT_MS);
      await released;

      expect(push.unsubscribeFromPush).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never throws when the preference cannot be persisted', async () => {
    const update = vi
      .spyOn(useNotificationStore.getState(), 'updatePreferences')
      .mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });

    await expect(releaseDevicePushSubscription()).resolves.toBeUndefined();

    expect(push.unsubscribeFromPush).toHaveBeenCalled();
    update.mockRestore();
  });

  it('finishes and stays pending when the browser never reports its subscription', async () => {
    vi.useFakeTimers();
    try {
      push.lookupExistingSubscription.mockReturnValueOnce(new Promise(() => undefined));
      const released = releaseDevicePushSubscription();

      await vi.advanceTimersByTimeAsync(PUSH_RELEASE_STEP_TIMEOUT_MS);
      await released;
    } finally {
      vi.useRealTimers();
    }

    await releasePendingDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(1);
  });

  it('reports whether a leftover release is finished', async () => {
    push.unsubscribeFromPush.mockResolvedValue(false);
    await releaseDevicePushSubscription();

    await expect(releasePendingDevicePush()).resolves.toBe(false);

    push.unsubscribeFromPush.mockResolvedValue(true);
    await expect(releasePendingDevicePush()).resolves.toBe(true);
  });

  it('runs one release at a time', async () => {
    push.unsubscribeFromPush.mockResolvedValueOnce(false);
    await releaseDevicePushSubscription();
    push.unsubscribeFromPush.mockClear();

    await Promise.all([releasePendingDevicePush(), releasePendingDevicePush()]);

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a device that cannot do push', async () => {
    push.isPushSupported.mockReturnValue(false);

    await releaseDevicePushSubscription();

    expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
