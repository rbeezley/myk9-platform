import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useWaitlistManagementData } from '../useWaitlistManagementData';
import { createTestQueryClient } from '@/test/utils/testUtils';

vi.mock('@/hooks/queries/useJudgeDayCapacity', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useJudgeDayCapacity')>()),
  useJudgeDayCapacity: () => ({ judgeDays: [] }),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/services/database/waitlists', () => {
  // As the app creates a dog: `name` reads as the call name; the registered name is not on it.
  const dog = { id: 'dog-1', name: 'Rex', call_name: 'Rex' };
  const row = { id: 'row-1', class_id: 'class-1', dog_id: 'dog-1', position: 1, dog };
  return {
    getClassesWithWaitlistCounts: vi.fn().mockResolvedValue({
      data: [{ id: 'class-1', name: 'Novice A', waitlist_count: 1, offered_count: 1 }],
      error: null,
    }),
    getWaitlistByClass: vi.fn().mockResolvedValue({ data: [row], error: null }),
    getWaitlistOffersByClass: vi
      .fn()
      .mockResolvedValue({ data: [row], runOut: [row], error: null }),
    getRegisteredNamesByDog: vi.fn(async () => new Map([['dog-1', ['Best In Show Maximilian']]])),
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: createTestQueryClient() }, children);

describe('Waitlist dog search', () => {
  // MYK9-3525: a secretary searches by the name on the paper entry form.
  it.each([
    ['part of the registered name', 'maximil', 1],
    ['part of the call name', 'rex', 1],
    ['a name no dog has', 'bella', 0],
  ])('matches the queues, offers and run-out offers on %s', async (_label, term, found) => {
    const { result } = renderHook(() => useWaitlistManagementData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(result.current.groups).toHaveLength(1));

    act(() => result.current.setSearchTerm(term));

    await waitFor(() => expect(result.current.groups).toHaveLength(found));
    expect(result.current.offers).toHaveLength(found);
    expect(result.current.runOutOffers).toHaveLength(found);
  });
});
