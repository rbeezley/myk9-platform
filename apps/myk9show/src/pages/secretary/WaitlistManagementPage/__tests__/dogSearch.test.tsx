import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useWaitlistManagementData } from '../useWaitlistManagementData';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';

vi.mock('@/hooks/queries/useJudgeDayCapacity', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useJudgeDayCapacity')>()),
  useJudgeDayCapacity: () => ({ judgeDays: [] }),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock('@/services/database/waitlists', () => {
  // As the app creates a dog: `name` reads as the call name; the registered name is not on it.
  const row = (dog_id: string, call_name: string) => ({
    id: `row-${dog_id}`,
    class_id: 'class-1',
    dog_id,
    position: 1,
    dog: { id: dog_id, name: call_name, call_name },
  });
  return {
    getClassesWithWaitlistCounts: vi.fn().mockResolvedValue({
      data: [{ id: 'class-1', name: 'Novice A', waitlist_count: 1, offered_count: 1 }],
      error: null,
    }),
    getWaitlistByClass: vi.fn().mockResolvedValue({ data: [row('waiting', 'Rex')], error: null }),
    getWaitlistOffersByClass: vi.fn().mockResolvedValue({
      data: [row('offered', 'Ace')],
      runOut: [row('lapsed', 'Zip')],
      error: null,
    }),
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: createTestQueryClient() }, children);

describe('Waitlist dog search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // MYK9-3525: a secretary searches by the name on the paper entry form.
  it.each([
    ['a waiting dog by registered name', 'maximil', [1, 0, 0]],
    ['an offered dog by registered name', 'duchess', [0, 1, 0]],
    ['a run-out offer by registered name', 'viscount', [0, 0, 1]],
    ['a call name', 'rex', [1, 0, 0]],
    ['a name no dog has', 'bella', [0, 0, 0]],
  ])('finds %s', async (_label, term, found) => {
    vi.spyOn(replicatedDogRegistrationsTable, 'getRegistrationsForDogs').mockResolvedValue([
      { dog_id: 'waiting', registered_name: 'Best In Show Maximilian' },
      { dog_id: 'offered', registered_name: 'Grand Duchess' },
      { dog_id: 'lapsed', registered_name: 'The Viscount' },
    ]);
    const { result } = renderHook(() => useWaitlistManagementData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(result.current.groups).toHaveLength(1));

    act(() => result.current.setSearchTerm(term));

    expect([
      result.current.groups.length,
      result.current.offers.length,
      result.current.runOutOffers.length,
    ]).toEqual(found);
  });
});
