import React, { type ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { useMonogramLandingData } from '../useMonogramLandingData';

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByShowQuery: () => ({ data: [] }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: null, loading: false }),
}));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

function wrapper({ children }: { children: ReactNode }) {
  return React.createElement(QueryClientProvider, { client: queryClient }, children);
}

function makeShow(overrides: Partial<Show> = {}): Show {
  return {
    id: 'show-1',
    name: 'Spring Scent Work Trial',
    organization: 'AKC',
    clubName: 'Bexar County Kennel Club',
    startDate: '2026-06-12',
    endDate: '2026-06-14',
    entryOpenDate: '2026-05-13',
    entryCloseDate: '2026-06-03',
    preEntryFee: '25',
    dayOfShowFee: '22',
    acceptsDayOfEntries: true,
    ...overrides,
  } as Show;
}

type TrialOverrides = Omit<Partial<Trial>, 'trialNumber'> & { trialNumber?: string | number };

function makeTrial(overrides: TrialOverrides = {}): Trial {
  const { trialNumber = '1', ...rest } = overrides;
  return {
    id: 't1',
    name: `Trial ${trialNumber}`,
    trialNumber: `Trial ${trialNumber}`,
    trialDate: '2026-06-12',
    ...rest,
  } as Trial;
}

describe('useMonogramLandingData', () => {
  it('offers no day-of fee anywhere on a pre-entry-only show', () => {
    const fees = (show: Show) =>
      renderHook(() => useMonogramLandingData(show, null, []), { wrapper }).result.current.fees.map(
        fee => fee.label
      );

    expect(fees(makeShow())).toEqual(['First entry', 'Day-of entry']);
    expect(fees(makeShow({ acceptsDayOfEntries: false }))).toEqual(['First entry']);
    expect(fees(makeShow({ acceptsDayOfEntries: false, preEntryFee: '' }))).toEqual([]);
  });

  it('derives monogramLetters from the club name', () => {
    const show = makeShow({ clubName: 'Bexar County Kennel Club' });
    const { result } = renderHook(() => useMonogramLandingData(show, null, []), { wrapper });
    expect(result.current.monogramLetters).toBe('BCKC');
  });

  it('falls back to the show name when no club name is set', () => {
    const show = makeShow({
      clubName: undefined as unknown as string,
      name: 'Lone Pine Trial',
    });
    const { result } = renderHook(() => useMonogramLandingData(show, null, []), { wrapper });
    expect(result.current.monogramLetters).toBe('LPT');
  });

  it('returns "?" when neither club nor show name resolve', () => {
    const show = makeShow({
      clubName: undefined as unknown as string,
      name: undefined as unknown as string,
    });
    const { result } = renderHook(() => useMonogramLandingData(show, null, []), { wrapper });
    expect(result.current.monogramLetters).toBe('?');
  });

  it('sorts trials by trial number and dedupes judges by name', () => {
    const show = makeShow();
    const trials: Trial[] = [
      makeTrial({ id: 't3', trialNumber: 3, judge: 'Marcus Whitfield' }),
      makeTrial({ id: 't1', trialNumber: 1, judge: 'Catherine Beagles' }),
      makeTrial({ id: 't2', trialNumber: 2, judge: 'Catherine Beagles' }),
    ];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });

    expect(result.current.trials.map(t => t.id)).toEqual(['t1', 't2', 't3']);
    expect(result.current.judges.map(j => j.name)).toEqual([
      'Catherine Beagles',
      'Marcus Whitfield',
    ]);
    expect(result.current.judges[0]?.initials).toBe('CB');
    expect(result.current.judges[1]?.initials).toBe('MW');
  });

  it('accumulates trial labels (the stored name, MYK9-704) per judge across multiple trials', () => {
    const show = makeShow();
    const trials: Trial[] = [
      makeTrial({ id: 't1', trialNumber: 1, judge: 'Catherine Beagles' }),
      makeTrial({ id: 't2', trialNumber: 2, judge: 'Marcus Whitfield' }),
      makeTrial({ id: 't3', trialNumber: 3, judge: 'Catherine Beagles' }),
      makeTrial({ id: 't4', trialNumber: 4, judge: 'Catherine Beagles' }),
    ];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });

    const beagles = result.current.judges.find(j => j.name === 'Catherine Beagles');
    const whitfield = result.current.judges.find(j => j.name === 'Marcus Whitfield');

    expect(beagles?.trials).toEqual(['Trial 1', 'Trial 3', 'Trial 4']);
    expect(whitfield?.trials).toEqual(['Trial 2']);
  });

  it('does not duplicate trial numbers when same trial appears twice for a judge', () => {
    const show = makeShow();
    const trials: Trial[] = [
      makeTrial({ id: 't1', trialNumber: 1, judge: 'Catherine Beagles' }),
      // Same trial ID: assignments de-duplicate by trial, not label (MYK9-704).
      makeTrial({ id: 't1', trialNumber: 1, judge: 'Catherine Beagles' }),
    ];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });
    expect(result.current.judges[0]?.trials).toEqual(['Trial 1']);
  });

  it('skips trials with no judge assigned when deriving the judges list', () => {
    const show = makeShow();
    const trials: Trial[] = [
      makeTrial({ trialNumber: 1, judge: 'Catherine Beagles' }),
      makeTrial({ id: 't2', trialNumber: 2 }), // no judge
    ];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });
    expect(result.current.judges.length).toBe(1);
    expect(result.current.trials.length).toBe(2);
  });

  it('reports the show-level total entry limit, the one the premium PDF prints', () => {
    const show = makeShow({ maxTotalEntries: 360 });
    const trials: Trial[] = [
      makeTrial({ id: 't1', trialNumber: 1, maxTotalEntries: 100 }),
      makeTrial({ id: 't2', trialNumber: 2 }),
    ];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });
    expect(result.current.entryLimit).toBe(360);
  });

  it('returns null entryLimit when the show has no limit', () => {
    const show = makeShow();
    const trials: Trial[] = [makeTrial({ trialNumber: 1 })];
    const { result } = renderHook(() => useMonogramLandingData(show, null, trials), { wrapper });
    expect(result.current.entryLimit).toBeNull();
  });

  it('formats fees into label + amount pairs', () => {
    const show = makeShow({ preEntryFee: '25', dayOfShowFee: '22' });
    const { result } = renderHook(() => useMonogramLandingData(show, null, []), { wrapper });
    expect(result.current.fees).toEqual([
      { label: 'First entry', amount: expect.stringContaining('25') },
      { label: 'Day-of entry', amount: expect.stringContaining('22') },
    ]);
  });

  it('builds the entry wizard URL from the show id', () => {
    const show = makeShow({ id: 'show-abc' });
    const { result } = renderHook(() => useMonogramLandingData(show, null, []), { wrapper });
    expect(result.current.entryWizardUrl).toBe('/shows/show-abc/register');
  });

  it('falls back to /shows when no show is supplied', () => {
    const { result } = renderHook(() => useMonogramLandingData(null, null, []), { wrapper });
    expect(result.current.entryWizardUrl).toBe('/shows');
    expect(result.current.monogramLetters).toBe('?');
  });

  it("reads the show's entry close date, not a trial's (MYK9-2686: the server gates on the show's)", () => {
    const show = makeShow({ entryCloseDate: '2026-06-03' });
    const trial = makeTrial({ entryCloseDate: '2026-05-30' }) as Trial;
    const { result } = renderHook(() => useMonogramLandingData(show, trial, []), { wrapper });
    expect(result.current.entryCloseDate).toBe('2026-06-03');
  });
});
