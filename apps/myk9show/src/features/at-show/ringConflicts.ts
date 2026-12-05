/**
 * Ring-conflict detection for the signed-in exhibitor's at-show entry lists.
 *
 * A conflict = two or more of MY entries near the front simultaneously in
 * DIFFERENT in-progress classes (covers both one-dog-two-classes and the
 * common one-handler-multiple-dogs case). "Near the front" = in the ring, or
 * within `leadDogs` (the existing notification preference) of going in.
 *
 * Queue positions reuse ringside's `computeDogsAheadInList` so the conflict
 * threshold and the visible "N dogs ahead" pill can never disagree.
 *
 * Deliberately separate from `useNotificationMonitor`'s `detectConflicts`:
 * that computes per-dog at alert time over realtime payloads; this computes
 * per-account at render time over replicated rows (offline-safe). Informational
 * only — marking `check_in_status='conflict'` stays a human action.
 */

import { computeDogsAheadInList, type Entry, type DogsAheadResult } from '@myk9/ringside';
import { resolveClaim, type ClaimState } from '@myk9/ringside/run-queue';
import { isAwaitingApproval, isNonRunningEntry } from '@/features/_shared/entryAccounting';
import { isFinishedWhileWithheld } from '../../../../../supabase/functions/_shared/runOrder';

/** Minimal structural slice of a ReplicatedEntry the detector reads. */
export interface RingConflictEntry {
  id: string;
  classId?: string | undefined;
  armband?: string | undefined;
  runOrder?: number | undefined;
  isScored?: boolean | undefined;
  /** The server's finished verdict (`is_finished`, MYK9-2786): done, outcome withheld. */
  isFinished?: boolean | undefined;
  is_finished?: boolean | undefined;
  /** Read only to tell a withheld result from a visible one (a reset reads 'pending'). */
  resultStatus?: string | undefined;
  result_status?: string | undefined;
  checkInStatus?: string | undefined;
  entryStatus?: string | undefined;
  entry_status?: string | undefined;
  status?: string | undefined;
  dogCallName?: string | undefined;
}

/** Minimal structural slice of a class the detector reads. */
export interface RingConflictClass {
  classId: string;
  className: string;
  inProgress: boolean;
  /** `classes.scores_on_paper` (null = follows the show), for the claim fallback (MYK9-1970). */
  scoresOnPaper?: boolean | null | undefined;
}

export interface DetectMyRingConflictsInput {
  entries: RingConflictEntry[];
  classes: RingConflictClass[];
  ownEntryIds: ReadonlySet<string>;
  /**
   * The claim state per own entry (`useOwnEntryClaims`). Only an explicit `live` is a countdown;
   * a paper, stale or missing claim makes no "N away" (MYK9-1970).
   */
  claims: ReadonlyMap<string, ClaimState>;
  /** The show's device-scoring switch: a class that follows the show is paper when it is off. */
  showUsesDeviceScoring?: boolean | null | undefined;
  /** Near-up threshold, from `notificationStore.preferences.leadDogs` (1–5). */
  leadDogs: number;
}

/**
 * Map a replicated row onto the fields ringside's `computeDogsAheadInList` reads
 * (id, armband, exhibitorOrder, isScored, status, inRing).
 *
 * `satisfies Pick<Entry, …>` type-checks each field against `Entry` so drift in
 * these six is caught at compile time; the trailing `as unknown as Entry` only
 * bridges the many other required-but-unread `Entry` fields. `status` is narrowed
 * from the replicated string to `Entry`'s union here (the one genuinely ambiguous
 * field), defaulting an absent check-in to `'no-status'`.
 */
function toQueueEntry(entry: RingConflictEntry): Entry {
  return {
    id: entry.id,
    // A missing armband stays null; the queue orders by runOrder/id, not by 0.
    armband: entry.armband != null && entry.armband !== '' ? Number(entry.armband) : null,
    isScored: entry.isScored ?? false,
    status: (entry.checkInStatus ?? 'no-status') as Entry['status'],
    inRing: entry.checkInStatus === 'in-ring',
    // A Pending dog holds no place in line: the one shared predicate (MYK9-2391).
    ...(isAwaitingApproval(entry) && { awaitingApproval: true }),
    // Omit when absent rather than write `undefined` (exactOptionalPropertyTypes).
    ...(entry.runOrder !== undefined && { exhibitorOrder: entry.runOrder }),
  } satisfies Partial<Entry> as unknown as Entry;
}

export interface NearUpItem {
  entryId: string;
  classId: string;
  className: string;
  callName: string;
  result: DogsAheadResult;
}

export function describeNearUp(item: NearUpItem): string {
  if (item.result?.kind === 'in-ring') return `${item.callName} in the ring in ${item.className}`;
  if (item.result?.kind === 'waiting' && item.result.dogsAhead === 0) {
    return `${item.callName} next in ${item.className}`;
  }
  const n = item.result?.kind === 'waiting' ? item.result.dogsAhead : 0;
  return `${item.callName} ${n} away in ${item.className}`;
}

/**
 * Returns entryId → conflict label ("Sparky next in Barn Hunt Open") for every
 * own entry involved in a conflict. Both (all) sides get an annotation, each
 * describing the OTHER class(es). Empty map = no conflicts.
 */
export function detectMyRingConflicts(
  input: DetectMyRingConflictsInput
): ReadonlyMap<string, string> {
  const { entries, classes, ownEntryIds, leadDogs, claims, showUsesDeviceScoring } = input;
  const result = new Map<string, string>();
  if (ownEntryIds.size === 0) return result;

  const inProgress = new Map(
    classes.filter(cls => cls.inProgress).map(cls => [cls.classId, cls.className])
  );
  if (inProgress.size < 2) return result;

  const entriesByClass = new Map<string, RingConflictEntry[]>();
  for (const entry of entries) {
    if (
      entry.isScored ||
      // Done by a recorded result (absent, excused, disqualified) the exhibitor cannot see yet.
      isFinishedWhileWithheld(entry) ||
      entry.checkInStatus === 'pulled' ||
      isNonRunningEntry({
        entryStatus: entry.entryStatus ?? entry.entry_status ?? entry.status,
      })
    ) {
      continue;
    }
    if (!entry.classId || !inProgress.has(entry.classId)) continue;
    const bucket = entriesByClass.get(entry.classId);
    if (bucket) bucket.push(entry);
    else entriesByClass.set(entry.classId, [entry]);
  }

  // A paper class makes no conflict, even for a dog in the ring (MYK9-1970).
  const paperClassIds = new Set(
    classes
      .filter(
        cls => resolveClaim({ classOnPaper: cls.scoresOnPaper, showUsesDeviceScoring }) === 'paper'
      )
      .map(cls => cls.classId)
  );
  const nearUp: NearUpItem[] = [];
  for (const [classId, classEntries] of entriesByClass) {
    if (paperClassIds.has(classId)) continue;
    const queueEntries = classEntries.map(toQueueEntry);
    for (const entry of classEntries) {
      if (!ownEntryIds.has(entry.id)) continue;
      const position = computeDogsAheadInList(
        queueEntries,
        entry.id,
        claims.get(entry.id) ?? 'stale'
      );
      const isNearUp =
        position?.kind === 'in-ring' ||
        (position?.kind === 'waiting' && position.dogsAhead <= leadDogs);
      if (!isNearUp) continue;
      nearUp.push({
        entryId: entry.id,
        classId,
        className: inProgress.get(classId) ?? classId,
        callName: entry.dogCallName ?? 'Your dog',
        result: position,
      });
    }
  }

  const involvedClasses = new Set(nearUp.map(item => item.classId));
  if (involvedClasses.size < 2) return result;

  for (const item of nearUp) {
    const others = nearUp.filter(other => other.classId !== item.classId);
    if (others.length === 0) continue;
    result.set(item.entryId, others.map(describeNearUp).join(' · '));
  }
  return result;
}
