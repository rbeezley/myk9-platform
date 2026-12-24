import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({
  from: vi.fn(),
  delete: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
  rpc: vi.fn(),
}));
const push = vi.hoisted(() => ({
  isPushSupported: vi.fn(),
  lookupExistingSubscription: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  ...push,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: rows.from, rpc: rows.rpc },
}));

import { presentReleasedPush, readPushRelease } from '@/pushReleaseFlag';
import { fakeCacheStorage } from '@/test/utils/fakeCacheStorage';
import { claimPushSubscription } from './claimPushSubscription';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import {
  PUSH_RELEASE_STEP_TIMEOUT_MS,
  deleteDevicePushRow,
  dropSignedOutDevicePush,
} from './releaseDevicePush';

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
    notice.close.mockReset();
    vi.stubGlobal('caches', fakeCacheStorage());
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: async () => ({ getNotifications: async () => [notice] }),
      },
    });
    rows.rpc.mockReset().mockResolvedValue({ error: null });
    rows.select.mockReset().mockResolvedValue({ data: [{ user_id: 'user-a' }], error: null });
    rows.eq.mockReset().mockReturnValue({ select: rows.select });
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

  it('finishes when the row delete never answers', async () => {
    vi.useFakeTimers();
    try {
      rows.select.mockReturnValue(new Promise(() => undefined));
      const done = deleteDevicePushRow();
      await vi.advanceTimersByTimeAsync(PUSH_RELEASE_STEP_TIMEOUT_MS);
      await expect(done).resolves.toBeTypeOf('function');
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

  it('finishes a failed unsubscribe when another account signs in', async () => {
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));
    await dropSignedOutDevicePush();
    storeSession({ id: 'user-b' });

    await dropSignedOutDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(2);
    expect(await readPushRelease()).toBe('clear');
  });

  it('leaves a subscription the next account has claimed', async () => {
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));
    await dropSignedOutDevicePush();
    storeSession({ id: 'user-b' });
    await claimPushSubscription({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } });

    await dropSignedOutDevicePush();

    expect(push.unsubscribeFromPush).toHaveBeenCalledTimes(1);
  });

  it('owes nothing once the browser is unsubscribed', async () => {
    await dropSignedOutDevicePush();

    expect(await readPushRelease()).toBe('clear');
  });

  it('puts the row back when the sign-out keeps the session', async () => {
    storeSession({ id: 'user-a' });
    const restore = await deleteDevicePushRow();

    await restore();

    expect(rows.rpc).toHaveBeenCalledWith('claim_my_push_subscription', {
      p_endpoint: ENDPOINT,
      p_p256dh: 'p',
      p_auth: 'a',
    });
  });

  it('does not take over a row that was another account’s', async () => {
    storeSession({ id: 'admin' });
    const restore = await deleteDevicePushRow();

    await restore();

    expect(rows.rpc).not.toHaveBeenCalled();
  });

  it('claims nothing when this account had no row to delete', async () => {
    storeSession({ id: 'user-a' });
    rows.select.mockResolvedValue({ data: [], error: null });
    const restore = await deleteDevicePushRow();

    await restore();

    expect(rows.rpc).not.toHaveBeenCalled();
  });

  it('keeps the guard when a claim from before the sign-out answers late', async () => {
    let answer: (value: { error: null }) => void = () => undefined;
    rows.rpc.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const claim = claimPushSubscription({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } });
    await vi.waitFor(() => expect(rows.rpc).toHaveBeenCalled());
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));
    await dropSignedOutDevicePush();

    answer({ error: null });
    await claim;

    expect(await readPushRelease()).toBe('owed');
  });

  it('treats an unreadable flag as unknown, not as nothing owed', async () => {
    vi.stubGlobal('caches', {
      open: async () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    storeSession({ id: 'user-a' });

    await dropSignedOutDevicePush();

    expect(await readPushRelease()).toBe('unknown');
    expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
  });

  it('shows no private text for a push that arrives while the release is owed', async () => {
    push.unsubscribeFromPush.mockRejectedValueOnce(new Error('offline'));
    await dropSignedOutDevicePush();
    const showNeutralNotice = vi.fn().mockResolvedValue(undefined);
    const unsubscribe = vi.fn().mockResolvedValue(true);

    await presentReleasedPush('owed', {
      showNeutralNotice,
      getSubscription: async () => ({ unsubscribe }),
    });

    expect(showNeutralNotice).toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalled();
    expect(await readPushRelease()).toBe('clear');
  });
});
