/**
 * Pure summary of an exhibitor's day for the top of "Your dogs today" (MYK9-3068).
 *
 * Reads only the rows the phone already holds plus the server's place in line, so it adds no
 * read and no polling. Every entry is classified ONCE (`classify`); totals, approvals and the
 * next run all read that one answer, so they cannot disagree. It never reads a result outcome,
 * only whether a run is finished, and it never claims a count the row below would not: dogs
 * ahead comes only from a live server place (MYK9-992).
 */
import type { QueuePlaces } from '@/hooks/queries/useMyEntryQueuePlaces';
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
  if (detail.isScored || detail.isSettled === true) return 'done';
  if (detail.isCancelled === true || detail.notRunning === true) return 'out';
  if (detail.checkInStatus === 'pulled') return 'out';
  if (detail.awaitingApproval === true) return 'pending';
  return 'run';
}

/** "In progress" in the picker's vocabulary: the ring phases count (MYK9-1513). */
const RUNNING_CLASS_STATUSES: ReadonlySet<string | undefined> = new Set([
  'in_progress',
  'briefing',
  'break',
  'offline-scoring',
]);

/**
 * Closeness to the ring, compared in order: in the ring now, then a class that is running (a
 * first place in a class that has not started never outranks a dog in one that has, whether or
 * not either has a position), then the fewest dogs ahead (unknown last). Ties keep running order.
 */
function closeness(detail: AtShowEntryDetail, places: QueuePlaces | undefined): number[] {
  const answer = places?.get(detail.entryId);
  const ahead = answer?.claimState === 'live' ? answer.place - 1 : Number.POSITIVE_INFINITY;
  return [
    detail.checkInStatus === 'in-ring' ? 0 : 1,
    RUNNING_CLASS_STATUSES.has(detail.classStatus) ? 0 : 1,
    ahead,
  ];
}

function isCloser(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number);
  }
  return false;
}

/** `ordered` is the day's list in running order (`orderMyEntriesToday`). */
export function summarizeMyDay(
  ordered: readonly AtShowEntryDetail[],
  places: QueuePlaces | undefined
): MyDaySummary {
  let doneRuns = 0;
  let outstanding = 0;
  let pendingApproval = 0;
  let upcoming: AtShowEntryDetail | undefined;
  let upcomingKey: number[] = [];
  for (const detail of ordered) {
    const state = classify(detail);
    if (state === 'done') doneRuns += 1;
    else if (state === 'pending') pendingApproval += 1;
    else if (state === 'run') {
      outstanding += 1;
      const key = closeness(detail, places);
      if (!upcoming || isCloser(key, upcomingKey)) {
        upcoming = detail;
        upcomingKey = key;
      }
    }
  }

  let next: MyNextRun | null = null;
  if (upcoming) {
    const answer = places?.get(upcoming.entryId);
    next = {
      entryId: upcoming.entryId,
      dogName: upcoming.dogName,
      className: upcoming.className,
      armband: upcoming.armband,
      dogsAhead: answer?.claimState === 'live' ? answer.place - 1 : null,
      inRing: upcoming.checkInStatus === 'in-ring',
      // The server's claim wins over the cached class flag (as withServerPlace does).
      paper: answer ? answer.claimState === 'paper' : upcoming.scoresOnPaper === true,
      needsCheckIn: upcoming.checkInStatus === 'no-status',
      orderPending: !upcoming.hasRunOrder,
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
