/**
 * Pure summary of an exhibitor's day for the top of "Your dogs today" (MYK9-3068).
 *
 * Reads only the rows the phone already holds plus the server's place in line, so it adds no
 * read and no polling. It never claims a count the row below would not: dogs ahead comes only
 * from a live server place (offline the places are absent, so the summary says "Waiting",
 * MYK9-992), and it never reads a result outcome, only whether a run is finished.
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
  /** Runs still possible today: a cancelled class, a pulled dog or a Pending entry is not one. */
  totalRuns: number;
  doneRuns: number;
  next: MyNextRun | null;
  /** Entries still waiting for the secretary's approval: they may yet run today. */
  pendingApproval: number;
  /** Every run that can happen has finished, and nothing is awaiting approval. */
  allDone: boolean;
}

const RUNNING_CLASS_STATUSES: ReadonlySet<string | undefined> = new Set([
  'in_progress',
  'briefing',
  'break',
  'offline-scoring',
]);

function isClassRunning(classStatus: string | undefined): boolean {
  return RUNNING_CLASS_STATUSES.has(classStatus);
}

function isRun(detail: AtShowEntryDetail): boolean {
  if (detail.isScored) return true;
  if (detail.isSettled === true) return true;
  if (detail.isCancelled === true) return false;
  if (detail.awaitingApproval === true) return false;
  if (detail.notRunning === true) return false;
  return detail.checkInStatus !== 'pulled';
}

function isDone(detail: AtShowEntryDetail): boolean {
  return detail.isScored || detail.isSettled === true;
}

/** `ordered` is the day's list in running order (`orderMyEntriesToday`). */
export function summarizeMyDay(
  ordered: readonly AtShowEntryDetail[],
  places: QueuePlaces | undefined
): MyDaySummary {
  const runs = ordered.filter(isRun);
  const doneRuns = runs.filter(isDone).length;
  // The dog closest to the front leads: in the ring first, then dogs in a class that is running
  // (fewest dogs ahead), then the rest in running-order position. A first place in a class that
  // has not started never outranks a dog in a class already running.
  const rank = (detail: AtShowEntryDetail): number => {
    if (detail.checkInStatus === 'in-ring') return -1;
    const answer = places?.get(detail.entryId);
    const ahead = answer?.claimState === 'live' ? answer.place - 1 : Number.POSITIVE_INFINITY;
    return isClassRunning(detail.classStatus) ? ahead : ahead + 1_000_000;
  };
  let upcoming: AtShowEntryDetail | undefined;
  for (const detail of runs) {
    if (isDone(detail)) continue;
    if (!upcoming || rank(detail) < rank(upcoming)) upcoming = detail;
  }
  const pendingApproval = ordered.filter(
    detail => detail.awaitingApproval === true && !detail.isScored
  ).length;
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
  return {
    totalRuns: runs.length,
    doneRuns,
    next,
    pendingApproval,
    allDone: runs.length > 0 && doneRuns === runs.length && pendingApproval === 0,
  };
}
