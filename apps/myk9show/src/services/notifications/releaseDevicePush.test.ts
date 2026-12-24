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

  it('does nothing on a device that cannot do push', async () => {
    push.isPushSupported.mockReturnValue(false);

    await releaseDevicePushSubscription();

    expect(push.lookupExistingSubscription).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
