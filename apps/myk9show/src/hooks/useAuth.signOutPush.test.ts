/**
 * MYK9-3447: signing out removes this device's push subscription while the
 * session can still delete the row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const order = vi.hoisted(() => [] as string[]);
const auth = vi.hoisted(() => ({
  signOut: vi.fn(),
  listener: undefined as ((event: string, session: unknown) => void) | undefined,
}));
const rows = vi.hoisted(() => ({
  from: vi.fn(),
  delete: vi.fn(),
  eq: vi.fn(),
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
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } }),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        auth.listener = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signOut: auth.signOut,
    },
  },
  default: undefined,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: rows.from },
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { clearCachedHideCounts: vi.fn().mockResolvedValue(undefined) },
}));

import { useAuth } from '@/hooks/useAuth';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';

const ENDPOINT = 'https://push.example.test/this-device';

describe('useAuth sign-out releases the device push subscription', () => {
  beforeEach(() => {
    localStorage.clear();
    order.length = 0;
    auth.signOut.mockReset().mockImplementation(async () => {
      order.push('signOut');
      localStorage.clear(); // auth-js removes the stored session
      return { error: null };
    });
    rows.eq.mockReset().mockImplementation(async () => {
      order.push('delete');
      return { error: null };
    });
    // A live session is in storage until auth-js removes it.
    localStorage.setItem(
      deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''),
      JSON.stringify({ user: { id: 'user-a' } })
    );
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    push.isPushSupported.mockReturnValue(true);
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: {
        getRegistration: async () => ({}),
        ready: Promise.resolve({ getNotifications: async () => [] }),
      },
    });
    push.lookupExistingSubscription.mockReset().mockResolvedValue({
      status: 'subscribed',
      subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } },
    });
    push.unsubscribeFromPush.mockReset().mockResolvedValue(true);
  });

  it('deletes this device row by endpoint and unsubscribes before the session ends', async () => {
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.signOut();
    });

    expect(rows.from).toHaveBeenCalledWith('push_subscriptions');
    expect(rows.eq).toHaveBeenCalledWith('endpoint', ENDPOINT);
    expect(push.unsubscribeFromPush).toHaveBeenCalled();
    expect(order).toEqual(['delete', 'signOut']);
  });

  it('leaves other devices signed in when asked to sign out only this one (MYK9-3677)', async () => {
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.signOut('/at-show', { thisDeviceOnly: true });
    });

    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('keeps the browser subscription when the sign-out fails', async () => {
    auth.signOut.mockReset().mockResolvedValue({ error: new Error('storage blocked') });
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await expect(result.current.signOut()).rejects.toThrow('storage blocked');

    expect(push.unsubscribeFromPush).not.toHaveBeenCalled();
  });

  it('unsubscribes at once when the session ends on its own', async () => {
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));
    localStorage.clear(); // auth-js removes the expired or revoked session first

    act(() => auth.listener?.('SIGNED_OUT', null));

    await waitFor(() => expect(push.unsubscribeFromPush).toHaveBeenCalled());
  });
});
