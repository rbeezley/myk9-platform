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

const healthyPrints = {
  data: [] as unknown[] | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  syncFailed: false,
  refetch: vi.fn(),
};
const healthyPrinted = {
  data: { trials: [], classes: [], entries: [], registrationsReadComplete: true } as
    Record<string, unknown> | undefined,
  isError: false,
  isFetching: false,
  noticePending: false,
};

const harness = vi.hoisted(() => ({
  classQuery: {} as ClassQuery,
  prints: {} as Record<string, unknown>,
  printed: {} as Record<string, unknown>,
}));

vi.mock('../useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => harness.prints,
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: { assignedJudges: [] } }),
}));
vi.mock('@/hooks/queries/usePrintedSheetEntries', () => ({
  usePrintedSheetEntries: () => harness.printed,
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
    harness.prints = { ...healthyPrints };
    harness.printed = { ...healthyPrinted };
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
    expect(result.failed).toBe(false);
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

  // MYK9-3254 (round 3): every failed read must reach the count as terminal-failed, so the tab
  // shows "N+" or "?", never an exact number or a hidden zero.
  it.each([
    [
      'class rows failed their refresh',
      () => (harness.classQuery = { ...harness.classQuery, isError: true }),
    ],
    [
      'class rows unread and paused offline',
      () =>
        (harness.classQuery = { ...harness.classQuery, data: undefined, fetchStatus: 'paused' }),
    ],
    ['print history errored', () => (harness.prints = { ...healthyPrints, isError: true })],
    [
      'print history unread',
      () => (harness.prints = { ...healthyPrints, data: undefined, isError: true }),
    ],
    [
      'print confirmations failed to sync',
      () => (harness.prints = { ...healthyPrints, syncFailed: true }),
    ],
    [
      'printed sheets failed their refresh',
      () => (harness.printed = { ...healthyPrinted, isError: true }),
    ],
    [
      'printed sheets unread',
      () => (harness.printed = { ...healthyPrinted, data: undefined, isError: true }),
    ],
  ])('reports failed, not pending, when the %s', (_label, breakRead) => {
    breakRead();
    const result = run();
    expect(result.failed).toBe(true);
    expect(result.loading).toBe(false);
  });

  it('is pending, not failed, while a failing read is being retried', () => {
    harness.prints = { ...healthyPrints, isError: true, isFetching: true };
    const result = run();
    expect(result.loading).toBe(true);
    expect(result.failed).toBe(false);
  });
});
