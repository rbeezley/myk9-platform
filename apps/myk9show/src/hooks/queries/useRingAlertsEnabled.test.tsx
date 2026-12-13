import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRingAlertsEnabled } from './useRingAlertsEnabled';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/features/notifications/smsPreferenceService', () => ({
  loadSmsNotificationPreference: load,
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));
const online = vi.hoisted(() => ({ current: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => online.current }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useRingAlertsEnabled', () => {
  beforeEach(() => {
    load.mockReset();
    online.current = true;
  });

  it.each([
    [{ upcoming_runs: false }, false],
    [{ upcoming_runs: true }, true],
    [{ upcoming_runs: null }, true],
    [null, true],
  ])('reads %o as %s', async (row, expected) => {
    load.mockResolvedValue(row);
    const { result } = renderHook(() => useRingAlertsEnabled(), { wrapper });
    await waitFor(() => expect(result.current).toBe(expected));
    expect(load).toHaveBeenCalledWith('auth-user-1');
  });

  it('is unknown while offline and reads nothing', () => {
    online.current = false;
    const { result } = renderHook(() => useRingAlertsEnabled(), { wrapper });
    expect(result.current).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('is unknown when the read fails', async () => {
    load.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useRingAlertsEnabled(), { wrapper });
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
