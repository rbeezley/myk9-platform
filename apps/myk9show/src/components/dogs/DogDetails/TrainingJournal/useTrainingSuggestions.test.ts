import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTrainingSuggestions } from './useTrainingSuggestions';

const { platformRef, manualRef, titleRef } = vi.hoisted(() => ({
  titleRef: { current: {} as Record<string, unknown> },
  platformRef: { current: {} as Record<string, unknown> },
  manualRef: { current: {} as Record<string, unknown> },
}));

vi.mock('@/hooks/queries/useExhibitorResults', () => ({
  useExhibitorResults: () => platformRef.current,
}));
vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useManualResultsQuery: () => manualRef.current,
}));
vi.mock('@/hooks/useTitleProgress', () => ({
  useTitleProgress: () => ({ progressBySport: titleRef.current, titles: [] }),
}));
vi.mock('../TitleTracking/titleTrails', () => ({
  buildSportTrails: () => ({
    tracks: [
      {
        element: 'Interior',
        steps: [{ abbreviation: 'SIN', earnedLegs: 2, requiredLegs: 3 }],
      },
    ],
  }),
  currentStep: (steps: unknown[]) => steps[0],
}));
vi.mock('@/features/_shared/hooks/useDogActivity', () => ({
  useDogActivity: () => ({ upcoming: [] }),
}));

const loaded = (data: unknown[]) => ({ data, isLoading: false, isError: false });
const oldNqs = ['2026-01-01', '2026-01-02', '2026-01-03'].map(trial_date => ({
  element: 'Buried',
  trial_date,
  result_status: 'nq',
}));

const run = () => renderHook(() => useTrainingSuggestions('dog-1', [])).result.current;

beforeEach(() => {
  platformRef.current = loaded([]);
  manualRef.current = loaded(oldNqs);
  titleRef.current = {};
});

describe('useTrainingSuggestions result sources', () => {
  it('reports the qualifying rate once both sources are read', () => {
    expect(run()).toEqual([{ element: 'Buried', text: 'Qualified 0 of the last 3 runs.' }]);
  });

  it.each([
    ['still loading', { data: undefined, isLoading: true, isError: false }],
    ['unreadable', { data: undefined, isLoading: false, isError: true }],
    // Offline with nothing cached: React Query pauses, so neither flag is set.
    ['paused', { data: undefined, isLoading: false, isError: false }],
  ])('says nothing about the rate while trial results are %s', (_state, platform) => {
    platformRef.current = platform;
    expect(run()).toEqual([]);
  });

  it('says nothing from results while the logged results are not on this device', () => {
    titleRef.current = { sport: [] };
    manualRef.current = { data: undefined, isLoading: false, isError: false };
    expect(run()).toEqual([]);
  });

  it('names a title one run away once both sources are read', () => {
    titleRef.current = { sport: [] };
    manualRef.current = loaded([]);
    expect(run()).toEqual([{ element: 'Interior', text: 'One more qualifying run earns SIN.' }]);
  });
});
