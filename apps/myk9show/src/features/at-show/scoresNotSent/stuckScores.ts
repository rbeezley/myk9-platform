import type { UnsentWork } from '@/services/replication/unsentWork';
import {
  reportShowDayProblem,
  SCORE_STUCK_AFTER_MS,
} from '@/services/observability/showDayProblem';

/**
 * Score unit (entry) -> when this device first saw the NEWEST version of that score unsent
 * WHILE online and reachable.
 * The clock is online time only (owner decision 2026-11-28: "10 minutes while online"): a
 * judge who scored offline for an hour and reconnects starts at zero, and the owner of this
 * map drops it whenever the device goes offline, so a flaky link also restarts the clock.
 */
export type OnlineUnsentClock = Map<string, { showId: string; mutationId: string; since: number }>;

/**
 * The shows with a score unsent for more than 10 minutes of online time (MYK9-2402). Waiting and
 * refused scores both count; a superseded one is only awaiting removal and is not a score that
 * failed to save. A score with no show stamp cannot be attributed, so it is left out: the RPC
 * needs a show it can check the caller against. Call only while online and reachable. `now`
 * is on the caller's clock: the reporter passes visible (on-screen) time, not the wall clock.
 */
export function showsWithStuckScores(
  work: UnsentWork,
  clock: OnlineUnsentClock,
  now: number
): Set<string> {
  const live = new Set<string>();
  const shows = new Set<string>();
  for (const score of work.scores) {
    if (score.state === 'superseded' || !score.showId) continue;
    live.add(score.entryId);
    let tracked = clock.get(score.entryId);
    // The clock belongs to the newest unsent version (its mutation id), so a replacement score
    // for the same dog never inherits the timer of the one it replaced, even when no read saw
    // the queue empty in between (a suspended tab).
    const mutationId = score.mutation.id;
    if (!tracked || tracked.showId !== score.showId || tracked.mutationId !== mutationId) {
      tracked = { showId: score.showId, mutationId, since: now };
      clock.set(score.entryId, tracked);
    }
    if (now - tracked.since > SCORE_STUCK_AFTER_MS) shows.add(score.showId);
  }
  // A score that left the queue (sent, removed) stops counting.
  for (const entryId of clock.keys()) {
    if (!live.has(entryId)) clock.delete(entryId);
  }
  return shows;
}

/**
 * Time the page has been on screen (MYK9-2402). The stuck clock runs on this, not on the wall
 * clock: a locked phone or a backgrounded tab is not online scoring time, and its timers and
 * queue reads are throttled, so what it last read is not evidence either.
 */
export interface VisibleTimeClock {
  /** Visible milliseconds banked before the current visible spell. */
  banked: number;
  /** When the current visible spell began; null while hidden. */
  visibleSince: number | null;
}

export function startVisibleTime(now: number, visible: boolean): VisibleTimeClock {
  return { banked: 0, visibleSince: visible ? now : null };
}

/** Visible milliseconds so far. A backward clock step never takes time away. */
export function visibleTimeAt(clock: VisibleTimeClock, now: number): number {
  return clock.banked + (clock.visibleSince === null ? 0 : Math.max(0, now - clock.visibleSince));
}

/** Record a visibility change. Repeating the current state changes nothing. */
export function setVisibleTime(clock: VisibleTimeClock, now: number, visible: boolean): void {
  if (visible) {
    if (clock.visibleSince === null) clock.visibleSince = now;
    return;
  }
  clock.banked = visibleTimeAt(clock, now);
  clock.visibleSince = null;
}

/**
 * Shows already reported in this app session (MYK9-2402, owner decision 2026-12-03). A show is
 * reported once while it has a stuck score, with no retry; the server pages once per show per
 * show-local day. A show with no score past the online criterion is forgotten (its scores were
 * sent, or an offline spell restarted the online clock), so a later incident reports again and
 * the server answers a same-day repeat without paging.
 */
const reportedShows = new Map<string, symbol>();

/** Report each newly stuck show once. Pass the full current set from showsWithStuckScores. */
export function reportStuckShows(stuck: ReadonlySet<string>): void {
  for (const showId of reportedShows.keys()) {
    if (!stuck.has(showId)) reportedShows.delete(showId);
  }
  for (const showId of stuck) {
    if (reportedShows.has(showId)) continue;
    // Held while the report is in flight. False means nothing was sent (signed out), so the mark
    // is released and the next check may report; a real RPC attempt is never retried.
    const attempt = Symbol(showId);
    reportedShows.set(showId, attempt);
    void reportShowDayProblem('score_stuck', showId).then(attempted => {
      if (!attempted && reportedShows.get(showId) === attempt) reportedShows.delete(showId);
    });
  }
}

export function resetStuckScoreReportsForTests(): void {
  reportedShows.clear();
}
