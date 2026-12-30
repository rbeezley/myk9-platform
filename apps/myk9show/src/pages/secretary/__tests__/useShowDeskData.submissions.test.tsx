import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rollUpFirstDayPaperwork } from '@/features/show-map/cockpit/firstTrialPaperwork';
import { useShowDeskData } from '../useShowDeskData';

// MYK9-3254 (Codex round 8): sent results decide which classes still need closing out, so the
// result-submission history is one of the reads the Needs Attention count waits for. A slow read
// holds the count; a failed or offline read makes it a floor, never an exact total.
const settled = { isSuccess: true, isRefetchError: false, fetchStatus: 'idle' };
const harness = vi.hoisted(() => ({
  submissions: {} as Record<string, unknown>,
  trials: [] as unknown[],
  trialClasses: {} as Record<string, unknown[]>,
  online: true,
}));

vi.mock('@/features/registration/useShowEntryMethod', () => ({ useShowEntryMethod: () => {} }));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: { id: 'show-1', assignedJudges: [] }, isLoading: false }),
}));
vi.mock('../useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    trials: harness.trials,
    trialClasses: harness.trialClasses,
    hasConfirmedSnapshot: true,
    readFailed: false,
    readPending: false,
    retry: () => {},
  }),
}));
vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useSecretaryShowEntriesQuery: () => ({
    data: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: () => {},
  }),
}));
vi.mock('../useShowEntriesRefreshAfterWrite', () => ({
  useShowEntriesRefreshAfterWrite: () => () => {},
}));
vi.mock('@/features/publishing/useShowJudgesForChecks', () => ({
  useShowJudgesForChecks: () => ({ judges: [], forChecks: [], loading: false }),
}));
vi.mock('@/hooks/queries/useSecretaryTasks', () => ({
  useSecretaryTasks: () => ({ data: [], isFetching: false, isError: false, ...settled }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => harness.online }));
vi.mock('@tanstack/react-query', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  // The incidents read: answered, current.
  useQuery: () => ({ data: [], isFetching: false, isError: false, ...settled }),
}));
vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useResultSubmissions: () => harness.submissions,
}));

function reads() {
  const { readsPending, readsStale, resultsHistoryUnread } = renderHook(() =>
    useShowDeskData('show-1')
  ).result.current;
  return { readsPending, readsStale, resultsHistoryUnread };
}

describe('useShowDeskData result submissions (MYK9-3254)', () => {
  beforeEach(() => {
    harness.online = true;
    harness.submissions = { data: [], isFetching: false, isError: false, ...settled };
  });

  it('is settled and current once the history answered', () => {
    expect(reads()).toEqual({
      readsPending: false,
      readsStale: false,
      resultsHistoryUnread: false,
    });
  });

  it('holds the count while the history is on its way', () => {
    harness.submissions = {
      data: undefined,
      isFetching: true,
      isError: false,
      isSuccess: false,
      isRefetchError: false,
      fetchStatus: 'fetching',
    };
    expect(reads().readsPending).toBe(true);
  });

  it('makes the count a floor when the history failed', () => {
    harness.submissions = {
      data: undefined,
      isFetching: false,
      isError: true,
      isSuccess: false,
      isRefetchError: false,
      fetchStatus: 'idle',
    };
    expect(reads()).toEqual({
      readsPending: false,
      readsStale: true,
      resultsHistoryUnread: true,
    });
  });

  it('makes the count a floor when the history never ran offline', () => {
    harness.online = false;
    harness.submissions = {
      data: undefined,
      isFetching: false,
      isError: false,
      isSuccess: false,
      isRefetchError: false,
      fetchStatus: 'paused',
    };
    expect(reads()).toEqual({
      readsPending: false,
      readsStale: true,
      resultsHistoryUnread: true,
    });
  });
});

describe('useShowDeskData class names (MYK9-3768)', () => {
  it('keeps "Preliminary" through to the changed-since-printed note', () => {
    const interior = { element: 'Interior', level: 'Advanced', section: '' };
    harness.submissions = { data: [], isFetching: false, isError: false, ...settled };
    harness.trials = [{ id: 't1', showId: 'show-1', trialDate: '2026-12-05' }];
    harness.trialClasses = {
      t1: [
        { ...interior, id: 'plain', name: 'Interior Advanced' },
        { ...interior, id: 'prelim', name: 'Interior Advanced Preliminary' },
      ],
    };
    const { showClasses } = renderHook(() => useShowDeskData('show-1')).result.current;
    harness.trials = [];
    harness.trialClasses = {};

    const stale = [{ reportId: 'check-in-sheet', state: 'stale' }];
    const rolled = rollUpFirstDayPaperwork({
      trials: [{ id: 't1', trialDate: '2026-12-05' }],
      classes: showClasses,
      byClassId: new Map(showClasses.map(cls => [cls.id, stale])) as never,
      available: true,
    });
    expect(rolled.changedClasses.map(cls => cls.name)).toEqual([
      'Interior Advanced',
      'Interior Advanced Preliminary',
    ]);
  });
});
