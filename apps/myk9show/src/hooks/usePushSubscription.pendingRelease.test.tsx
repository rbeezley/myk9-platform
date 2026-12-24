/**
 * MYK9-3447: while a signed-out release is unfinished, the old endpoint must not
 * be claimed for another account.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  release: vi.fn(),
  subscribeToPush: vi.fn(),
  lookup: vi.fn(),
}));

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  isPushSupported: () => true,
  subscribeToPush: mocks.subscribeToPush,
  lookupExistingSubscription: mocks.lookup,
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('@/services/notifications/releaseDevicePush', () => ({
  releasePendingDevicePush: mocks.release,
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-b' } }),
}));

import { usePushSubscription } from '@/hooks/usePushSubscription';

describe('usePushSubscription with an unfinished release', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'test-key');
    vi.stubGlobal('Notification', { permission: 'granted' });
    mocks.release.mockReset().mockResolvedValue(false);
    mocks.rpc.mockReset().mockResolvedValue({ error: null });
    mocks.subscribeToPush.mockReset();
    mocks.lookup.mockReset();
    return () => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    };
  });

  it('refuses to subscribe', async () => {
    const { result } = renderHook(() => usePushSubscription());

    await expect(result.current.subscribe()).resolves.toEqual({
      ok: false,
      reason: 'subscribe-failed',
    });

    expect(mocks.subscribeToPush).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('does not re-claim the old endpoint on reconcile', async () => {
    const { result } = renderHook(() => usePushSubscription());

    await result.current.reconcile();

    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
