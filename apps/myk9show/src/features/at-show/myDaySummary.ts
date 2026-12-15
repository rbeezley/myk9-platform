/**
 * Pure summary of an exhibitor's day for the top of "Your dogs today" (MYK9-3068).
 *
 * Reads only the rows the phone already holds plus the server's place in line, so it adds no
 * read and no polling. Every entry is classified ONCE (`classify`); totals, approvals and the
 * next run all read that one answer, so they cannot disagree. It never reads a result outcome,
 * only whether a run is finished, and it never claims a count the row below would not: dogs
 * ahead comes only from a live server place (MYK9-992).
 */
import type { ClassProgressByEntry, QueuePlaces } from '@/hooks/queries/useMyEntryQueuePlaces';
import type { AtShowEntryDetail } from './myAtShowEntryDetails.helpers';

export interface MyNextRun {
  entryId: string;
  dogName: string;
  className: string | null;
  armband: string | null;
  /** Dogs in front of this one from a live server place; null when it is not known. */
  dogsAhead: number | null;
  inRing: boolean;
  /** A paper class: no countdown, the ring calls the number (MYK9-1970). */
  paper: boolean;
  /** Not yet checked in: the card's own action comes first. */
  needsCheckIn: boolean;
  /** No running order posted yet, so there is no position to give. */
  orderPending: boolean;
  /**
   * MYK9-3080: how many of this class's dogs have finished, from the server. Null unless the
   * class is scored on devices and recently active: a paper class is counted by hand later, and
   * a quiet class's count may be old, so neither claims a number.
   */
  classProgress: { finished: number; total: number } | null;
}

export interface MyDaySummary {
  /** Runs that are finished or still possible; out-of-play entries are not runs. */
  totalRuns: number;
  doneRuns: number;
  next: MyNextRun | null;
  /** Entries still waiting for the secretary's approval: they may yet run today. */
  pendingApproval: number;
  /** Every run that can happen has finished, and nothing is awaiting approval. */
  allDone: boolean;
}

/** `out`: cancelled class, pulled, scratched, moved or otherwise not running. */
type EntryState = 'done' | 'out' | 'pending' | 'run';

function classify(detail: AtShowEntryDetail): EntryState {
  if (detail.isScored || detail.isSettled === true || detail.checkInStatus === 'completed')
    return 'done';
  if (detail.isCancelled === true || detail.notRunning === true) return 'out';
  if (detail.checkInStatus === 'pulled') return 'out';
  if (detail.awaitingApproval === true) return 'pending';
  return 'run';
}

/** A run that can still happen: the entries whose class progress the day summary may show. */
export function isOutstandingRun(detail: AtShowEntryDetail): boolean {
  return classify(detail) === 'run';
}

/** `ordered` is the day's list in running order (`orderMyEntriesToday`). */
export function summarizeMyDay(
  ordered: readonly AtShowEntryDetail[],
  places: QueuePlaces | undefined,
  classProgress?: ClassProgressByEntry
): MyDaySummary {
  let doneRuns = 0;
  let outstanding = 0;
  let pendingApproval = 0;
  let upcoming: AtShowEntryDetail | undefined;
  for (const detail of ordered) {
    const state = classify(detail);
    if (state === 'done') doneRuns += 1;
    else if (state === 'pending') pendingApproval += 1;
    else if (state === 'run') {
      outstanding += 1;
      // The list's own order (class start, then place in line) decides: no second ranking here.
      upcoming ??= detail;
    }
  }

  let next: MyNextRun | null = null;
  if (upcoming) {
    const answer = places?.get(upcoming.entryId);
    const progress = classProgress?.get(upcoming.entryId);
    next = {
      entryId: upcoming.entryId,
      dogName: upcoming.dogName,
      className: upcoming.className,
      armband: upcoming.armband,
      dogsAhead: answer?.claimState === 'live' ? answer.place - 1 : null,
      inRing: upcoming.checkInStatus === 'in-ring',
      // The server's claim wins over the cached class flag (as withServerPlace does).
      // The server's claim wins over the cached class flag, from the place when the dog waits,
      // else from the class's own claim (an in-ring or not-yet-checked-in dog has no place).
      paper: answer
        ? answer.claimState === 'paper'
        : progress
          ? progress.claimState === 'paper'
          : upcoming.scoresOnPaper === true,
      needsCheckIn: upcoming.checkInStatus === 'no-status',
      orderPending: !upcoming.hasRunOrder,
      classProgress:
        progress?.claimState === 'live'
          ? { finished: progress.finished, total: progress.total }
          : null,
    };
  }
  const totalRuns = doneRuns + outstanding;
  return {
    totalRuns,
    doneRuns,
    next,
    pendingApproval,
    allDone: totalRuns > 0 && outstanding === 0 && pendingApproval === 0,
  };
}
