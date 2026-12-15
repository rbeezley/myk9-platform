import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { createTestQueryClient } from '@/test/utils/testUtils';

const { readMock, profileState } = vi.hoisted(() => ({
  readMock: vi.fn(),
  profileState: { id: 'ex-1' as string | undefined },
}));

vi.mock('./drawRequestsRead', async importOriginal => ({
  ...(await importOriginal<typeof import('./drawRequestsRead')>()),
  readDrawRequests: readMock,
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: profileState.id ? { id: profileState.id } : null }),
}));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'auth-1',
}));

import { useDrawRequests } from './useDrawRequests';

function createWrapper() {
  const client = createTestQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const FLAG = 'myk9:has-draw-requests:auth-1';

describe('useDrawRequests.mayHaveRequests', () => {
  beforeEach(() => {
    readMock.mockReset();
    window.localStorage.clear();
    profileState.id = 'ex-1';
  });

  it('holds back the first-run message while the first read runs, then releases it when empty', async () => {
    readMock.mockResolvedValue([]);
    const { result } = renderHook(() => useDrawRequests(), { wrapper: createWrapper() });
    expect(result.current.mayHaveRequests).toBe(true);
    await waitFor(() => expect(result.current.mayHaveRequests).toBe(false));
  });

  it('keeps holding it back when the read fails but the device knows requests exist', async () => {
    window.localStorage.setItem(FLAG, '1');
    readMock.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useDrawRequests(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(result.current.mayHaveRequests).toBe(true);
  });

  it('holds it back before the exhibitor profile resolves when requests are remembered', () => {
    window.localStorage.setItem(FLAG, '1');
    profileState.id = undefined;
    const { result } = renderHook(() => useDrawRequests(), { wrapper: createWrapper() });
    expect(result.current.mayHaveRequests).toBe(true);
    expect(result.current.unavailable).toBe(true);
  });

  it('does not hold it back for a brand-new exhibitor whose read failed', async () => {
    readMock.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useDrawRequests(), { wrapper: createWrapper() });
    await waitFor(() => expect(readMock).toHaveBeenCalled());
    await waitFor(() => expect(result.current.mayHaveRequests).toBe(false));
  });
});
