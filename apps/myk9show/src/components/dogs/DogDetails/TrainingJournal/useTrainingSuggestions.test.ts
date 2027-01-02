import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTrainingSuggestions } from './useTrainingSuggestions';

const { sources } = vi.hoisted(() => ({
  sources: {
    platform: {} as Record<string, unknown>,
    manual: {} as Record<string, unknown>,
    qualifying: {} as Record<string, unknown>,
  },
}));

vi.mock('@/hooks/queries/useExhibitorResults', () => ({
  useExhibitorResults: () => sources.platform,
}));
vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useManualResultsQuery: () => sources.manual,
  useQualifyingManualResultsQuery: () => sources.qualifying,
}));
vi.mock('@/hooks/useTitleProgress', () => ({
  useTitleProgress: () => ({ progressBySport: { sport: [] }, titles: [] }),
}));
vi.mock('../TitleTracking/titleTrails', () => ({
  buildSportTrails: () => ({
    tracks: [
      { element: 'Interior', steps: [{ abbreviation: 'SIN', earnedLegs: 2, requiredLegs: 3 }] },
    ],
  }),
  currentStep: (steps: unknown[]) => steps[0],
}));
vi.mock('@/features/_shared/hooks/useDogActivity', () => ({
  useDogActivity: () => ({ upcoming: [] }),
}));

// The states React Query can report for one read.
const read = (data: unknown[]) => ({ data, isSuccess: true, isError: false });
const UNREAD = {
  'still loading': { data: undefined, isSuccess: false, isError: false },
  'paused offline with nothing cached': { data: undefined, isSuccess: false, isError: false },
  failed: { data: undefined, isSuccess: false, isError: true },
  'stale after a failed refresh': { data: [], isSuccess: false, isError: true },
  // useExhibitorResults can flag an error over cached data, e.g. when the dog list failed.
  'flagged in error over cached data': { data: [], isSuccess: true, isError: true },
};

const oldNqs = ['2026-01-01', '2026-01-02', '2026-01-03'].map(trial_date => ({
  element: 'Buried',
  trial_date,
  result_status: 'nq',
}));

const run = () => renderHook(() => useTrainingSuggestions('dog-1', [])).result.current;

beforeEach(() => {
  sources.platform = read([]);
  sources.manual = read(oldNqs);
  sources.qualifying = read([]);
});

describe('useTrainingSuggestions result sources', () => {
  it('speaks about the rate and a near title once every source is read', () => {
    expect(run()).toEqual([
      { element: 'Buried', text: 'Qualified 0 of the last 3 runs.' },
      { element: 'Interior', text: 'One more qualifying run earns SIN.' },
    ]);
  });

  it.each(
    (['platform', 'manual', 'qualifying'] as const).flatMap(source =>
      Object.entries(UNREAD).map(([state, value]) => [source, state, value] as const)
    )
  )('says nothing from results while %s results are %s', (source, _state, value) => {
    sources[source] = value;
    expect(run()).toEqual([]);
  });
});
