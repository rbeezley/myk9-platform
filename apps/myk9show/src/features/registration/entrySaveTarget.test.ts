/** MYK9-3666: the class step asks the same question as the save about a dog still being sent. */
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ dog: vi.fn(), registrations: vi.fn() }));
vi.mock('@/services/replication', () => ({
  replicatedDogsTable: { getPendingMutationIdsForRow: mocks.dog },
  replicatedDogRegistrationsTable: { getPendingMutationIdsForDog: mocks.registrations },
}));

import { useHasUnsentDog } from './entrySaveTarget';

function setup(enabled: boolean) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useHasUnsentDog(['dog-1'], enabled), { wrapper });
}

describe('useHasUnsentDog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dog.mockResolvedValue([]);
    mocks.registrations.mockResolvedValue([]);
  });

  it('is true while the dog waits, and stops being true once it is sent', async () => {
    mocks.dog.mockResolvedValueOnce(['write-1']);
    const { result } = setup(true);
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(result.current).toBe(false), { timeout: 4_500 });
  });

  it('turns true when the dog is edited here later, such as a registration added', async () => {
    const { result } = setup(true);
    await waitFor(() => expect(mocks.dog).toHaveBeenCalled());
    expect(result.current).toBe(false);
    mocks.registrations.mockResolvedValue(['write-1']);
    await waitFor(() => expect(result.current).toBe(true), { timeout: 4_500 });
  });

  it('does not look when the answer is not needed', () => {
    const { result } = setup(false);
    expect(result.current).toBe(false);
    expect(mocks.dog).not.toHaveBeenCalled();
  });
});
