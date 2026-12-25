import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it } from 'vitest';
import { createChainableQuery, mockSupabase, resetMockSupabase } from '@/test/mocks/supabase';
import { useShowResults } from './useShowResults';

function row(classId: string, trialId: string, element: string) {
  return {
    class_id: classId,
    class_name: `${element} Novice`,
    class_element: element,
    class_level: 'Novice',
    class_results_released_at: '2026-10-04T15:00:00Z',
    trial_id: trialId,
    dog_id: 'dog-1',
    handler: 'Ann Handler',
    dog_call_name: 'Rex',
    dog_breed: 'Beagle',
    armband: '101',
    final_placement: 1,
  };
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client }, children);
}

// The database orders by element, so Sunday's Buried arrives ahead of Saturday's Container.
const ROWS = [
  row('b-sun', 'sun', 'Buried'),
  row('c-sun', 'sun', 'Container'),
  row('c-sat', 'sat', 'Container'),
];

async function read(trials: unknown[]) {
  mockSupabase.from.mockImplementation((table: string) =>
    createChainableQuery({
      data: table === 'trials' ? trials : table === 'classes' ? [] : ROWS,
      error: null,
    })
  );
  const { result } = renderHook(() => useShowResults('show-1'), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return result.current.data?.map(cls => [cls.classId, cls.trialName]);
}

const SAT = { id: 'sat', date: '2026-03-14', trial_number: '1', name: null };
const SUN = { id: 'sun', date: '2026-03-15', trial_number: '2', name: null };

describe('useShowResults trials (MYK9-3517)', () => {
  beforeEach(() => {
    resetMockSupabase();
  });

  it('names each class and runs in trial order, keeping element order inside a trial', async () => {
    expect(await read([SUN, SAT])).toEqual([
      ['c-sat', 'Trial 1 · Mar 14'],
      ['b-sun', 'Trial 2 · Mar 15'],
      ['c-sun', 'Trial 2 · Mar 15'],
    ]);
  });

  it('numbers two trials that would otherwise read the same', async () => {
    const twin = { date: '2026-03-14', name: 'Saturday Trial' };
    expect(
      await read([
        { ...twin, id: 'sun', trial_number: '2' },
        { ...twin, id: 'sat', trial_number: '1' },
      ])
    ).toEqual([
      ['c-sat', 'Saturday Trial · Mar 14 (1)'],
      ['b-sun', 'Saturday Trial · Mar 14 (2)'],
      ['c-sun', 'Saturday Trial · Mar 14 (2)'],
    ]);
  });

  it('leaves a one-trial show unnamed and in database order', async () => {
    expect(await read([SAT])).toEqual([
      ['b-sun', undefined],
      ['c-sun', undefined],
      ['c-sat', undefined],
    ]);
  });
});
