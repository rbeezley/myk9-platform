import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useWaitlistOwnerNames } from '../useWaitlistOwnerNames';

const loadHandlerPeople = vi.fn();
const listeners = vi.hoisted(() => ({
  dogs: [] as Array<() => void>,
  people: [] as Array<() => void>,
}));
const revision = vi.hoisted(() => ({ value: 0 }));
vi.mock('@/services/database/entries/handlerHydration', () => ({
  loadHandlerPeople: (ids: string[]) => loadHandlerPeople(ids),
  getHandlerPeopleHydrationRevision: () => revision.value,
  subscribeHandlerPeopleHydration: (listener: () => void) => {
    listeners.people.push(listener);
    return () => {};
  },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    getDogById: async (id: string) => (id === 'no-dog' ? null : { ownerId: `owner-of-${id}` }),
    subscribe: (listener: () => void) => {
      listeners.dogs.push(listener);
      return () => {};
    },
  },
}));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe('useWaitlistOwnerNames', () => {
  beforeEach(() => {
    client = new QueryClient();
    loadHandlerPeople.mockReset();
    listeners.dogs.length = 0;
    listeners.people.length = 0;
  });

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

  it.each([
    [
      'the names finish loading',
      () => {
        revision.value += 1;
        listeners.people.forEach(listener => listener());
      },
    ],
    ['a dog changes on this device', () => listeners.dogs.forEach(listener => listener())],
  ])('reads again when %s', async (_name, notify) => {
    const alex = new Map([['owner-of-d1', { first_name: 'Alex', last_name: 'Rivera' }]]);
    loadHandlerPeople.mockResolvedValueOnce(new Map()).mockResolvedValue(alex);
    const { result } = renderHook(() => useWaitlistOwnerNames(['d1']), { wrapper });
    await waitFor(() => expect(loadHandlerPeople).toHaveBeenCalled());
    expect(result.current).toEqual({});

    act(notify);
    await waitFor(() => expect(result.current).toEqual({ d1: 'Alex Rivera' }));
  });

  it('asks nothing for an empty queue', () => {
    const { result } = renderHook(() => useWaitlistOwnerNames([]), { wrapper });
    expect(result.current).toEqual({});
    expect(loadHandlerPeople).not.toHaveBeenCalled();
  });
});
