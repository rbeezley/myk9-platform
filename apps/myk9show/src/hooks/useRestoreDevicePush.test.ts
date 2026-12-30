import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const auth = vi.hoisted(() => ({ user: null as { id: string; is_anonymous?: boolean } | null }));
const restore = vi.hoisted(() => vi.fn());
const dismiss = vi.hoisted(() => vi.fn());
const dismissById = vi.hoisted(() => vi.fn());

const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));
vi.mock('@/lib/notifications', () => ({ notifications: { dismissById } }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth }));
vi.mock('@/services/notifications/restoreDevicePush', () => ({
  restoreDevicePush: restore,
}));
vi.mock('@/services/notifications/restorePushNotice', () => ({
  dismissRestorePushNotice: dismiss,
}));

import { useRestoreDevicePush } from './useRestoreDevicePush';

describe('useRestoreDevicePush', () => {
  beforeEach(() => {
    restore.mockReset().mockResolvedValue('settled');
    dismiss.mockReset();
    auth.user = null;
  });

  it('runs for the signed-in account and clears its message at sign-out', async () => {
    auth.user = { id: 'user-a' };
    const { rerender } = renderHook(() => useRestoreDevicePush());
    await waitFor(() => expect(restore).toHaveBeenCalledWith('user-a', expect.any(Function)));

    restore.mock.calls[0]?.[1]();
    expect(navigate).toHaveBeenCalledWith('/account?section=notifications');

    auth.user = null;
    rerender();

    expect(dismiss).toHaveBeenCalled();
  });

  it('takes down the "alerts will stop" message once they sign in (MYK9-3817)', () => {
    auth.user = { id: 'user-a' };
    renderHook(() => useRestoreDevicePush());

    expect(dismissById).toHaveBeenCalledWith('ring-alerts-stopped');
  });

  it('skips a ringside passcode session', () => {
    auth.user = { id: 'anon', is_anonymous: true };
    renderHook(() => useRestoreDevicePush());

    expect(restore).not.toHaveBeenCalled();
  });

  it('tries again when the app comes back to the front', async () => {
    restore.mockResolvedValueOnce('retry');
    auth.user = { id: 'user-a' };
    renderHook(() => useRestoreDevicePush());
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
  });

  it('tries again once a slow service worker is ready', async () => {
    let ready: (registration: unknown) => void = () => undefined;
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(resolve => (ready = resolve)) },
    });
    try {
      restore.mockResolvedValueOnce('retry');
      auth.user = { id: 'user-a' };
      renderHook(() => useRestoreDevicePush());
      await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));

      ready({});

      await waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('tries again when the network returns', async () => {
    restore.mockResolvedValueOnce('retry');
    auth.user = { id: 'user-a' };
    renderHook(() => useRestoreDevicePush());
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
  });
});
