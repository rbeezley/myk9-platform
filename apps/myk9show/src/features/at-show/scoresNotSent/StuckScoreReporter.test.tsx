import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { UnsentScore, UnsentWork } from '@/services/replication/unsentWork';
import type { UnsentWorkState } from '@/hooks/useUnsentWork';
import { ScoreReporters } from './ScoreReporters';
import {
  resetStuckScoreReportsForTests,
  showsWithStuckScores,
  type OnlineUnsentClock,
} from './stuckScores';

const reportShowDayProblem = vi.fn<(...args: unknown[]) => Promise<boolean>>();
const useUnsentWorkState = vi.fn<() => UnsentWorkState>();
let unsent: UnsentWorkState;
let reachable = true;
let online = true;
let user: { id: string } | null = { id: 'u1' };
let visibility: DocumentVisibilityState = 'visible';
let visibilitySpy: ReturnType<typeof vi.spyOn>;

vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWorkState: () => useUnsentWorkState() }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => online }));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { getFailedMutations: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@/lib/serverReachability', () => ({ useServerReachable: () => reachable }));
vi.mock('@/services/observability/showDayProblem', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/observability/showDayProblem')>()),
  reportShowDayProblem: (...args: unknown[]) => reportShowDayProblem(...args),
}));

const START = new Date('2026-12-05T15:00:00Z').getTime();
const MINUTE = 60_000;

function score(
  showId: string | undefined,
  entryId: string,
  state: UnsentScore['state'] = 'waiting',
  mutationId = `m-${entryId}`
): UnsentScore {
  return {
    entryId,
    showId,
    entry: undefined,
    mutation: { id: mutationId, timestamp: START - 3 * 60 * MINUTE } as UnsentScore['mutation'],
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
  it('counts online time from when the device first saw the score unsent, not from when it was saved', () => {
    const clock: OnlineUnsentClock = new Map();
    // Saved three hours ago, offline; the device is now online for the first time.
    const work = workOf(score('show-a', 'e1'));

    expect([...showsWithStuckScores(work, clock, START)]).toEqual([]);
    expect([...showsWithStuckScores(work, clock, START + 10 * MINUTE)]).toEqual([]);
    expect([...showsWithStuckScores(work, clock, START + 10 * MINUTE + 1)]).toEqual(['show-a']);
  });

  it('counts a refused score, not a superseded one or one with no show', () => {
    const clock: OnlineUnsentClock = new Map();
    const work = workOf(
      score('show-a', 'e1', 'refused'),
      score('show-b', 'e2', 'superseded'),
      score(undefined, 'e3')
    );
    showsWithStuckScores(work, clock, START);

    expect([...showsWithStuckScores(work, clock, START + 11 * MINUTE)]).toEqual(['show-a']);
  });

  it('a replacement score for the same dog starts its own clock, with no empty read between', () => {
    const clock: OnlineUnsentClock = new Map();
    showsWithStuckScores(workOf(score('show-a', 'e1', 'waiting', 'm-old')), clock, START);

    // Eight minutes later the newest version is a different mutation; the old timer is not inherited.
    const replaced = workOf(score('show-a', 'e1', 'waiting', 'm-new'));
    expect([...showsWithStuckScores(replaced, clock, START + 8 * MINUTE)]).toEqual([]);
    expect([...showsWithStuckScores(replaced, clock, START + 11 * MINUTE)]).toEqual([]);
    expect([...showsWithStuckScores(replaced, clock, START + 18 * MINUTE + 1)]).toEqual(['show-a']);
  });

  it('stops counting a score that left the queue', () => {
    const clock: OnlineUnsentClock = new Map();
    showsWithStuckScores(workOf(score('show-a', 'e1')), clock, START);
    showsWithStuckScores(workOf(), clock, START + 5 * MINUTE);

    expect(clock.size).toBe(0);
  });
});

describe('ScoreReporters, stuck scores (MYK9-2402)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    resetStuckScoreReportsForTests();
    reportShowDayProblem.mockReset();
    reportShowDayProblem.mockResolvedValue(true);
    visibility = 'visible';
    visibilitySpy = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockImplementation(() => visibility);
    useUnsentWorkState.mockImplementation(() => unsent);
    reachable = true;
    online = true;
    user = { id: 'u1' };
    unsent = known(workOf(score('show-a', 'e1')));
  });

  afterEach(() => {
    visibilitySpy.mockRestore();
    vi.useRealTimers();
  });

  const setVisibility = (next: DocumentVisibilityState) => {
    visibility = next;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };

  const tick = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  it('a score saved offline long ago is not reported on reconnect, only after 10 online minutes', async () => {
    render(<ScoreReporters />);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    await tick(9 * MINUTE);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    await tick(2 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
  });

  it('going offline restarts the online clock', async () => {
    const { rerender } = render(<ScoreReporters />);
    await tick(8 * MINUTE);

    online = false;
    rerender(<ScoreReporters />);
    await tick(30 * MINUTE);
    online = true;
    rerender(<ScoreReporters />);
    await tick(8 * MINUTE);

    expect(reportShowDayProblem).not.toHaveBeenCalled();

    await tick(3 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
  });

  it('reports once per show while the incident stays open, with no retry', async () => {
    render(<ScoreReporters />);
    await tick(11 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);

    // Each 30 s re-check is its own act(), so the watcher re-evaluates the overdue score.
    await tick(30 * 1000);
    await tick(30 * 1000);
    await tick(30 * 1000);
    await tick(5 * MINUTE);

    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
  });

  it('a report that sent nothing (signed out) is attempted again at the next check', async () => {
    reportShowDayProblem.mockResolvedValueOnce(false);
    render(<ScoreReporters />);
    await tick(11 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);

    await tick(30 * 1000);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);

    // That attempt reached the server, so it is not repeated.
    await tick(30 * 1000);
    await tick(5 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);
  });

  it('reports again for the same show only after the incident closed', async () => {
    const { rerender } = render(<ScoreReporters />);
    await tick(11 * MINUTE);

    unsent = known(workOf());
    rerender(<ScoreReporters />);
    await tick(MINUTE);
    unsent = known(workOf(score('show-a', 'e2')));
    rerender(<ScoreReporters />);
    await tick(12 * MINUTE);

    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);
  });

  it.each([
    { name: 'offline', apply: () => (online = false) },
    { name: 'unreachable', apply: () => (reachable = false) },
    { name: 'signed out', apply: () => (user = null) },
  ])('while $name it reports nothing and reads no device storage', async ({ apply }) => {
    apply();
    render(<ScoreReporters />);
    await tick(30 * MINUTE);

    expect(reportShowDayProblem).not.toHaveBeenCalled();
    expect(useUnsentWorkState).not.toHaveBeenCalled();
  });

  it('does not count hidden time, and after the page returns waits for a fresh read', async () => {
    const { rerender } = render(<ScoreReporters />);
    await tick(5 * MINUTE);

    // A locked phone or a backgrounded tab: half an hour of wall clock is not online scoring time.
    setVisibility('hidden');
    await tick(30 * MINUTE);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    // Back on screen. The queue read held from before the page hid is not evidence, even once
    // the visible time alone passes ten minutes.
    setVisibility('visible');
    await tick(6 * MINUTE);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    // A fresh read that still holds the score: 11 visible minutes, so it is reported.
    unsent = known(workOf(score('show-a', 'e1')));
    rerender(<ScoreReporters />);
    await tick(0);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
  });

  it('a fresh read after the page returns reports only once the visible time passes ten minutes', async () => {
    const { rerender } = render(<ScoreReporters />);
    await tick(4 * MINUTE);
    setVisibility('hidden');
    await tick(30 * MINUTE);
    setVisibility('visible');

    unsent = known(workOf(score('show-a', 'e1')));
    rerender(<ScoreReporters />);
    await tick(MINUTE);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    await tick(6 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
  });

  it('a score sent while the page is hidden is forgotten, so a new score on that dog starts from zero', async () => {
    const { rerender } = render(<ScoreReporters />);
    await tick(5 * MINUTE);

    // Hidden: the score uploads, then the judge corrects the same dog in another tab.
    setVisibility('hidden');
    unsent = known(workOf());
    rerender(<ScoreReporters />);
    await tick(10 * MINUTE);
    unsent = known(workOf(score('show-a', 'e1')));
    rerender(<ScoreReporters />);
    await tick(10 * MINUTE);

    // Back on screen with a fresh read: the correction has waited no visible time yet.
    setVisibility('visible');
    unsent = known(workOf(score('show-a', 'e1')));
    rerender(<ScoreReporters />);
    await tick(6 * MINUTE);
    expect(reportShowDayProblem).not.toHaveBeenCalled();

    await tick(5 * MINUTE);
    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
    expect(reportShowDayProblem).toHaveBeenCalledWith('score_stuck', 'show-a');
  });

  it('reports nothing from a read that failed', async () => {
    unsent = { work: workOf(score('show-a', 'e1')), status: 'failed' };
    render(<ScoreReporters />);
    await tick(30 * MINUTE);

    expect(reportShowDayProblem).not.toHaveBeenCalled();
  });
});
