import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// Must stub env before tests run so the hook picks up the value on first render
vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'test-vapid-key');

// Hoist mock variables so they are available in vi.mock factory closures
const {
  mockRpc,
  mockDelete,
  mockFrom,
  mockMaybeSingle,
  mockUpdatePreferences,
  mockRequestPermission,
} = vi.hoisted(() => {
  const mockEq = vi.fn();
  mockEq.mockImplementation(() => ({
    eq: mockEq,
    then: (r: (v: unknown) => void) => r({ error: null }),
  }));
  const mockRpc = vi.fn<
    (name: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>
  >(() => Promise.resolve({ error: null }));
  const mockDelete = vi.fn(() => ({ eq: mockEq }));
  const mockMaybeSingle = vi.fn(() =>
    Promise.resolve<{ data: { push_enabled: boolean | null } | null; error: unknown }>({
      data: null,
      error: null,
    })
  );
  const mockSelect = vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })) }));
  const mockFrom = vi.fn(() => ({ delete: mockDelete, select: mockSelect }));
  const mockUpdatePreferences = vi.fn();
  const mockRequestPermission = vi.fn();
  return {
    mockEq,
    mockRpc,
    mockDelete,
    mockFrom,
    mockMaybeSingle,
    mockUpdatePreferences,
    mockRequestPermission,
  };
});

import { usePushSubscription } from '../usePushSubscription';
import {
  hadPushOnThisDevice,
  rememberPushOnThisDevice,
} from '@/services/notifications/pushOnThisDevice';

// Mock @myk9/notifications — spread actual exports to avoid clobbering
vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  isPushSupported: vi.fn(() => true),
  subscribeToPush: vi.fn(() =>
    Promise.resolve({
      endpoint: 'https://push.example.com/sub1',
      keys: { p256dh: 'key1', auth: 'auth1' },
    })
  ),
  unsubscribeFromPush: vi.fn(() => Promise.resolve(true)),
  getExistingSubscription: vi.fn(() => Promise.resolve(null)),
  lookupExistingSubscription: vi.fn(() => Promise.resolve({ status: 'none' as const })),
}));

// Mock supabase client — uses hoisted mockFrom
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

// Mock auth context
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-123' } }),
}));

// Mock notification store — uses hoisted mock functions
vi.mock('@/store/notificationStore', () => ({
  useNotificationStore: vi.fn((selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      preferences: { pushEnabled: false },
      permissionStatus: 'default',
      updatePreferences: mockUpdatePreferences,
      requestPermission: mockRequestPermission,
    })
  ),
}));

describe('usePushSubscription', () => {
  // The hook reads the global `Notification.permission`. Several tests (and other
  // test files) install a `globalThis.Notification` stub via Object.defineProperty
  // and never remove it, so under --sequence.shuffle a leaked `{ permission: 'denied' }`
  // makes the happy-path "subscribe and save" test return permission-denied. Snapshot
  // the descriptor before each test and restore it after so this file is self-contained.
  let notificationDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    notificationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Notification');
    delete (globalThis as { Notification?: unknown }).Notification;
  });

  afterEach(() => {
    if (notificationDescriptor) {
      Object.defineProperty(globalThis, 'Notification', notificationDescriptor);
    } else {
      delete (globalThis as { Notification?: unknown }).Notification;
    }
  });

  it('should expose subscribe and unsubscribe functions', () => {
    const { result } = renderHook(() => usePushSubscription());
    expect(result.current.subscribe).toBeInstanceOf(Function);
    expect(result.current.unsubscribe).toBeInstanceOf(Function);
    expect(result.current.isSupported).toBe(true);
  });

  it('should subscribe and save to Supabase', async () => {
    const { subscribeToPush } = await import('@myk9/notifications');
    const { result } = renderHook(() => usePushSubscription());

    let response: { ok: boolean; reason?: string } | undefined;
    await act(async () => {
      response = await result.current.subscribe();
    });

    expect(response).toEqual({ ok: true });
    expect(subscribeToPush).toHaveBeenCalledWith('test-vapid-key');
    expect(mockRpc).toHaveBeenCalledWith('claim_my_push_subscription', {
      p_endpoint: 'https://push.example.com/sub1',
      p_p256dh: 'key1',
      p_auth: 'auth1',
    });
    expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: true });
    expect(hadPushOnThisDevice('user-123')).toBe(true);
  });

  it('should unsubscribe and delete from Supabase', async () => {
    rememberPushOnThisDevice('user-123');
    // Override mock to return existing subscription (otherwise delete is skipped)
    const { unsubscribeFromPush, lookupExistingSubscription } = await import('@myk9/notifications');
    vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({
      status: 'subscribed',
      subscription: {
        endpoint: 'https://push.example.com/sub1',
        keys: { p256dh: 'key1', auth: 'auth1' },
      },
    });

    const { result } = renderHook(() => usePushSubscription());

    await act(async () => {
      await result.current.unsubscribe();
    });

    expect(unsubscribeFromPush).toHaveBeenCalled();
    expect(mockFrom).toHaveBeenCalledWith('push_subscriptions');
    expect(mockDelete).toHaveBeenCalled();
    expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
    expect(hadPushOnThisDevice('user-123')).toBe(false);
  });

  // Test permission-denied flow
  it('should return reason when permission is denied', async () => {
    // Simulate Notification.permission = 'denied' after request
    Object.defineProperty(globalThis, 'Notification', {
      value: { permission: 'denied' },
      configurable: true,
    });

    const { result } = renderHook(() => usePushSubscription());

    let response: { ok: boolean; reason?: string } | undefined;
    await act(async () => {
      response = await result.current.subscribe();
    });

    expect(response).toEqual({ ok: false, reason: 'permission-denied' });
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
  });

  // Test subscribe error handling
  it('should return reason when subscribeToPush throws', async () => {
    Object.defineProperty(globalThis, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    });

    const { subscribeToPush } = await import('@myk9/notifications');
    vi.mocked(subscribeToPush).mockRejectedValueOnce(new Error('SW not ready'));

    const { result } = renderHook(() => usePushSubscription());

    let response: { ok: boolean; reason?: string } | undefined;
    await act(async () => {
      response = await result.current.subscribe();
    });

    expect(response).toEqual({ ok: false, reason: 'subscribe-failed' });
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
  });

  it('reports failure and keeps the preference when the subscription is unknowable', async () => {
    // A service worker that never becomes ready cannot tell us whether this
    // device holds a subscription. Reporting success here would flip the toggle
    // off while the push_subscriptions row survives, so the user keeps getting
    // notifications they opted out of.
    const { lookupExistingSubscription, unsubscribeFromPush } = await import('@myk9/notifications');
    vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({ status: 'unavailable' });

    const { result } = renderHook(() => usePushSubscription());

    let response: { ok: boolean } | undefined;
    await act(async () => {
      response = await result.current.unsubscribe();
    });

    expect(response).toEqual({ ok: false });
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
    // Must bail BEFORE unsubscribing: if the registration became ready between
    // the two calls, dropping the browser subscription here would leave the
    // retry with no endpoint to identify the surviving server row by.
    expect(unsubscribeFromPush).not.toHaveBeenCalled();
  });

  it('should still update preferences when unsubscribe throws', async () => {
    const { unsubscribeFromPush } = await import('@myk9/notifications');
    vi.mocked(unsubscribeFromPush).mockRejectedValueOnce(new Error('failed'));

    const { result } = renderHook(() => usePushSubscription());
    await act(async () => {
      await result.current.unsubscribe();
    });

    expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
  });

  describe('reconcile', () => {
    const browserSub = {
      endpoint: 'https://push.example.com/sub1',
      keys: { p256dh: 'key1', auth: 'auth1' },
    };

    it('turns the flag off when the browser holds no subscription (stale local true)', async () => {
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('reports unavailable and leaves the flag untouched when the browser cannot say yet', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({ status: 'unavailable' });
      const { result } = renderHook(() => usePushSubscription());
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.reconcile();
      });
      expect(outcome).toBe('unavailable');
      expect(mockUpdatePreferences).not.toHaveBeenCalled();
    });

    it('reads Off when the worker is ready but still cannot say (workerReady pass)', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({ status: 'unavailable' });
      const { result } = renderHook(() => usePushSubscription());
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.reconcile({ workerReady: true });
      });
      expect(outcome).toBe('settled');
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
    });

    it('re-saves a browser subscription the server lacks and keeps the flag on', async () => {
      const { lookupExistingSubscription, subscribeToPush } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({
        status: 'subscribed',
        subscription: browserSub,
      });
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      expect(mockRpc).toHaveBeenCalledWith('claim_my_push_subscription', {
        p_endpoint: browserSub.endpoint,
        p_p256dh: 'key1',
        p_auth: 'auth1',
      });
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: true });
      expect(subscribeToPush).not.toHaveBeenCalled();
    });

    it('reads Off when the account opted out server-side, even with a live browser subscription', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({
        status: 'subscribed',
        subscription: browserSub,
      });
      mockMaybeSingle.mockResolvedValueOnce({ data: { push_enabled: false }, error: null });
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      expect(mockFrom).toHaveBeenCalledWith('notification_preferences');
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(mockUpdatePreferences).not.toHaveBeenCalledWith({ pushEnabled: true });
    });

    it('reads Off when the claim RPC is refused', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({
        status: 'subscribed',
        subscription: browserSub,
      });
      mockRpc.mockResolvedValueOnce({
        error: { message: 'Sign in to turn on push notifications' },
      });
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      errSpy.mockRestore();
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(mockUpdatePreferences).not.toHaveBeenCalledWith({ pushEnabled: true });
    });

    it('reads Off when the re-save fails', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({
        status: 'subscribed',
        subscription: browserSub,
      });
      mockRpc.mockResolvedValueOnce({ error: { message: 'boom' } });
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      errSpy.mockRestore();
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(mockUpdatePreferences).not.toHaveBeenCalledWith({ pushEnabled: true });
    });

    it('leaves the flag alone when the subscription state is unavailable', async () => {
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(lookupExistingSubscription).mockResolvedValueOnce({ status: 'unavailable' });
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      expect(mockUpdatePreferences).not.toHaveBeenCalled();
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('reads Off without asking the browser when permission is denied', async () => {
      Object.defineProperty(globalThis, 'Notification', {
        value: { permission: 'denied' },
        configurable: true,
        writable: true,
      });
      const { lookupExistingSubscription } = await import('@myk9/notifications');
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(lookupExistingSubscription).not.toHaveBeenCalled();
    });

    it('reads Off on a device that cannot do push at all', async () => {
      const { isPushSupported, lookupExistingSubscription } = await import('@myk9/notifications');
      vi.mocked(isPushSupported).mockReturnValue(false);
      const { result } = renderHook(() => usePushSubscription());
      await act(async () => {
        await result.current.reconcile();
      });
      vi.mocked(isPushSupported).mockReturnValue(true);
      expect(mockUpdatePreferences).toHaveBeenCalledWith({ pushEnabled: false });
      expect(lookupExistingSubscription).not.toHaveBeenCalled();
    });
  });
});
