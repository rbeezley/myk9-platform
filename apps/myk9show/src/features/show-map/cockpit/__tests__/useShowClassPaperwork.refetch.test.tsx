import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useShowClassPaperwork } from '../useShowClassPaperwork';

type ClassQuery = {
  data: unknown[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  isPlaceholderData: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  refetch: () => void;
};

const harness = vi.hoisted(() => ({
  classQuery: {} as ClassQuery,
}));

vi.mock('../useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({
    data: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    syncFailed: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: { assignedJudges: [] } }),
}));
vi.mock('@/hooks/queries/usePrintedSheetEntries', () => ({
  usePrintedSheetEntries: () => ({
    data: { trials: [], classes: [], entries: [], registrationsReadComplete: true },
    isError: false,
    isFetching: false,
    noticePending: false,
  }),
}));
vi.mock('@/hooks/queries/useShowClassRows', () => ({
  useShowClassRows: () => harness.classQuery,
}));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => true }));

const trials = [{ id: 'trial-1', trialDate: '2026-06-12' }];

function run() {
  return renderHook(() =>
    useShowClassPaperwork({ showId: 'show-1', trials, entries: [], returnTo: '/x' })
  ).result.current;
}

const cachedRows = [{ id: 'class-1', trial_id: 'trial-1' }];

describe('useShowClassPaperwork reads pending (MYK9-3254)', () => {
  beforeEach(() => {
    harness.classQuery = {
      data: cachedRows,
      isLoading: false,
      isFetching: false,
      isError: false,
      isPlaceholderData: false,
      fetchStatus: 'idle',
      refetch: vi.fn(),
    };
  });

  it('is settled when the class rows are current', () => {
    const result = run();
    expect(result.available).toBe(true);
    expect(result.loading).toBe(false);
  });

  it('counts cached class rows refetching on mount as pending, not as unknown paperwork', () => {
    harness.classQuery = { ...harness.classQuery, isFetching: true, fetchStatus: 'fetching' };
    const result = run();
    expect(result.available).toBe(false);
    expect(result.loading).toBe(true);
  });

  it('is terminal, not pending, when the class rows failed their refresh', () => {
    harness.classQuery = { ...harness.classQuery, isError: true };
    const result = run();
    expect(result.available).toBe(false);
    expect(result.loading).toBe(false);
  });

  it('is terminal, not pending, when the class rows are unread and paused offline', () => {
    harness.classQuery = { ...harness.classQuery, data: undefined, fetchStatus: 'paused' };
    const result = run();
    expect(result.available).toBe(false);
    expect(result.loading).toBe(false);
  });
});
