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
  supabase: { from: rows.from, rpc: rows.rpc },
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
    rows.select.mockReset().mockImplementation(async () => {
      order.push('delete');
      return { data: [{ user_id: 'user-a' }], error: null };
    });
    rows.eq.mockReset().mockReturnValue({ select: rows.select });
    // A live session is in storage until auth-js removes it.
    localStorage.setItem(
      deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''),
      JSON.stringify({ user: { id: 'user-a' } })
    );
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    rows.rpc.mockReset().mockResolvedValue({ error: null });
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

  it('keeps the browser subscription when the sign-out fails', async () => {
    auth.signOut.mockReset().mockResolvedValue({ error: new Error('storage blocked') });
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await expect(result.current.signOut()).rejects.toThrow('storage blocked');

    expect(rows.rpc).toHaveBeenCalledWith('claim_my_push_subscription', {
      p_endpoint: ENDPOINT,
      p_p256dh: 'p',
      p_auth: 'a',
    });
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
