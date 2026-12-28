import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useWaitlistOwnerNames } from '../useWaitlistOwnerNames';

const loadHandlerPeople = vi.fn();
vi.mock('@/services/database/entries/handlerHydration', () => ({
  loadHandlerPeople: (ids: string[]) => loadHandlerPeople(ids),
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    getDogById: async (id: string) => (id === 'no-dog' ? null : { ownerId: `owner-of-${id}` }),
  },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useWaitlistOwnerNames', () => {
  it("names each dog's owner and leaves out one it cannot read", async () => {
    loadHandlerPeople.mockResolvedValue(
      new Map([['owner-of-d1', { id: 'owner-of-d1', first_name: 'Alex', last_name: 'Rivera' }]])
    );
    const { result } = renderHook(() => useWaitlistOwnerNames(['d1', 'd2', 'no-dog']), {
      wrapper,
    });
    await waitFor(() => expect(result.current).toEqual({ d1: 'Alex Rivera' }));
    expect(loadHandlerPeople).toHaveBeenCalledWith(['owner-of-d1', 'owner-of-d2', '']);
  });

  it('asks nothing for an empty queue', () => {
    loadHandlerPeople.mockClear();
    const { result } = renderHook(() => useWaitlistOwnerNames([]), { wrapper });
    expect(result.current).toEqual({});
    expect(loadHandlerPeople).not.toHaveBeenCalled();
  });
});
