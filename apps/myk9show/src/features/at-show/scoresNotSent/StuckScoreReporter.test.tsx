import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { UnsentScore, UnsentWork } from '@/services/replication/unsentWork';
import type { UnsentWorkState } from '@/hooks/useUnsentWork';
import { StuckScoreReporter } from './StuckScoreReporter';
import { showsWithStuckScores } from './stuckScores';

const reportShowDayProblem = vi.fn();
let unsent: UnsentWorkState;
let reachable = true;

vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWorkState: () => unsent }));
vi.mock('@/lib/serverReachability', () => ({ useServerReachable: () => reachable }));
vi.mock('@/services/observability/showDayProblem', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/observability/showDayProblem')>()),
  reportShowDayProblem: (...args: unknown[]) => reportShowDayProblem(...args),
}));

const NOW = new Date('2026-12-05T15:00:00Z').getTime();
const MINUTE = 60_000;

function score(
  showId: string | undefined,
  ageMs: number,
  state: UnsentScore['state'] = 'waiting'
): UnsentScore {
  return {
    entryId: `entry-${showId}-${ageMs}`,
    showId,
    entry: undefined,
    mutation: { timestamp: NOW - ageMs } as UnsentScore['mutation'],
    state,
    retryIds: [],
    removeIds: [],
    hasOtherRefusedChange: false,
  };
}

function workOf(...scores: UnsentScore[]): UnsentWork {
  return {
    scores,
    unsentScoreCount: scores.length,
    otherChangeCount: 0,
    refusedCount: 0,
    total: scores.length,
  };
}

function known(work: UnsentWork): UnsentWorkState {
  return { work, status: 'known' };
}

describe('showsWithStuckScores (MYK9-2402)', () => {
  it('names only shows with a score unsent for more than 10 minutes', () => {
    const shows = showsWithStuckScores(
      workOf(
        score('show-a', 11 * MINUTE),
        score('show-b', 9 * MINUTE),
        score('show-b', 10 * MINUTE)
      ),
      NOW
    );

    expect([...shows]).toEqual(['show-a']);
  });

  it('counts a refused score, not a superseded one or one with no show', () => {
    const shows = showsWithStuckScores(
      workOf(
        score('show-a', 20 * MINUTE, 'refused'),
        score('show-b', 20 * MINUTE, 'superseded'),
        score(undefined, 20 * MINUTE)
      ),
      NOW
    );

    expect([...shows]).toEqual(['show-a']);
  });
});

describe('StuckScoreReporter (MYK9-2402)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    reportShowDayProblem.mockReset();
    reachable = true;
    unsent = known(workOf(score('show-a', 11 * MINUTE)));
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports a score stuck for more than 10 minutes while online, with its show', () => {
    render(<StuckScoreReporter />);

    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
  });

  it('reports once per show while the incident stays open, across clock ticks and re-reads', () => {
    const { rerender } = render(<StuckScoreReporter />);

    unsent = known(workOf(score('show-a', 12 * MINUTE)));
    rerender(<StuckScoreReporter />);
    act(() => {
      vi.advanceTimersByTime(90_000);
    });

    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
  });

  it('reports a score the moment it passes 10 minutes, on the clock alone', () => {
    unsent = known(workOf(score('show-a', 9.9 * MINUTE)));
    render(<StuckScoreReporter />);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
  });

  it('reports again for the same show only after the incident closed', () => {
    const { rerender } = render(<StuckScoreReporter />);

    unsent = known(workOf());
    rerender(<StuckScoreReporter />);
    unsent = known(workOf(score('show-a', 11 * MINUTE)));
    rerender(<StuckScoreReporter />);

    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);
  });

  it('reports each show once', () => {
    unsent = known(workOf(score('show-a', 11 * MINUTE), score('show-b', 15 * MINUTE)));
    render(<StuckScoreReporter />);

    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-b');
    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);
  });

  it('reports nothing while the device is offline or the server is unreachable', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const { rerender } = render(<StuckScoreReporter />);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    reachable = false;
    rerender(<StuckScoreReporter />);

    expect(reportShowDayProblem).not.toHaveBeenCalled();
  });

  it('reports nothing from a read that has not finished or failed', () => {
    unsent = { work: workOf(score('show-a', 11 * MINUTE)), status: 'failed' };
    render(<StuckScoreReporter />);

    expect(reportShowDayProblem).not.toHaveBeenCalled();
  });
});
