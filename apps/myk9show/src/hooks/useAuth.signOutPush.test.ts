/**
 * MYK9-3447: signing out removes this device's push subscription while the
 * session can still delete the row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const order = vi.hoisted(() => [] as string[]);
const auth = vi.hoisted(() => ({ signOut: vi.fn() }));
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
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signOut: auth.signOut,
    },
  },
  default: undefined,
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: rows.from } }));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { clearCachedHideCounts: vi.fn().mockResolvedValue(undefined) },
}));

import { useAuth } from '@/hooks/useAuth';

const ENDPOINT = 'https://push.example.test/this-device';

describe('useAuth sign-out releases the device push subscription', () => {
  beforeEach(() => {
    localStorage.clear();
    order.length = 0;
    auth.signOut.mockReset().mockImplementation(async () => {
      order.push('signOut');
      return { error: null };
    });
    rows.eq.mockReset().mockImplementation(async () => {
      order.push('delete');
      return { error: null };
    });
    rows.delete.mockReset().mockReturnValue({ eq: rows.eq });
    rows.from.mockReset().mockReturnValue({ delete: rows.delete });
    push.isPushSupported.mockReturnValue(true);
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
});
