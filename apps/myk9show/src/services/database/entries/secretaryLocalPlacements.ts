import { toast } from 'sonner';

import {
  applyLocalPlacements,
  type LocalPlacement,
  type OverlayEntry,
} from '@/features/placements/applyLocalPlacements';
import { currentAuthUserId } from '@/features/placements/placementOwner';
import { isTimedTrialType } from '@/features/placements/placementRule';
import {
  ownsLocalPlacements,
  readLocalPlacements,
  updateLocalPlacements,
} from '@/features/placements/localPlacementStore';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import type { SecretaryEntry } from './secretaryTypes';

let warnedNotKept = false;
function warnPlacementsNotKept(): void {
  if (warnedNotKept) return;
  warnedNotKept = true;
  toast.error('Placements are hidden on this laptop', {
    description:
      'This laptop could not keep a record of them (its storage is full or blocked, or no account is signed in). Free some space or sign in again.',
  });
}

/** No browser link. */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The row carries a local write the server has not acknowledged (the reads.ts pending signal). */
export function hasUnsyncedLocalWrite(entry: ReplicatedEntry): boolean {
  return entry._syncStatus !== undefined && entry._syncStatus !== 'synced';
}

function field(entry: ReplicatedEntry, camel: string, snake: string): unknown {
  const record = entry as unknown as Record<string, unknown>;
  return record[camel] ?? record[snake] ?? null;
}

function numberField(entry: ReplicatedEntry, camel: string, snake: string): number | null {
  const value = field(entry, camel, snake);
  if (value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function stringField(entry: ReplicatedEntry, camel: string, snake: string): string | undefined {
  const value = field(entry, camel, snake);
  return typeof value === 'string' ? value : undefined;
}

/**
 * MYK9-3130: the placements this laptop works out itself for the classes of `replicated` that
 * hold a score not yet sent while offline, or a snapshot waiting
 * for the server (`applyLocalPlacements`). `null` when none applies, which is nearly always.
 * Saves what it shows as the snapshot the server's answer is compared with after reconnecting.
 *
 * One function for every read that shows placements (Show Desk, results, reports, labels), so a
 * printed sheet and the screen cannot disagree.
 */
export async function computeLocalPlacements(
  showId: string,
  replicated: readonly ReplicatedEntry[]
): Promise<Map<string, LocalPlacement> | null> {
  const stored = readLocalPlacements(showId);
  const userId = await currentAuthUserId();
  // Another account's waiting placements are neither shown nor sent here.
  if (!ownsLocalPlacements(stored, userId)) return null;
  const state = stored;
  const unsyncedIds = new Set(replicated.filter(hasUnsyncedLocalWrite).map(entry => entry.id));
  const offline = isOffline();
  const hasState = Object.keys(state.snapshots).length > 0;
  if (!hasState && !(offline && unsyncedIds.size > 0)) return null;

  const [show, classes, trials, dogs] = await Promise.all([
    replicatedShowsTable.getShowById(showId).catch(() => null),
    replicatedClassesTable.getAllOrThrow().catch(() => []),
    replicatedTrialsTable.getTrialsByShow(showId).catch(() => []),
    replicatedDogsTable.getAllDogs().catch(() => []),
  ]);
  const classById = new Map(classes.map(c => [c.id, c]));
  const trialById = new Map(trials.map(t => [t.id, t]));
  const dogById = new Map(dogs.map(d => [d.id, d]));

  const entries: OverlayEntry[] = replicated
    .filter(entry => !(field(entry, 'deletedAt', 'deleted_at') ?? false))
    .map(entry => {
      const cls = entry.classId ? classById.get(entry.classId) : undefined;
      const trial = cls?.trialId ? trialById.get(cls.trialId) : undefined;
      const dog = entry.dogId ? dogById.get(entry.dogId) : undefined;
      return {
        id: entry.id,
        classId: entry.classId ?? null,
        armband: entry.armband ?? null,
        dogName:
          dog?.callName ||
          dog?.name ||
          stringField(entry, 'dogCallName', 'dog_call_name') ||
          'Unknown dog',
        className: cls?.name ?? 'this class',
        timed: isTimedTrialType(trial?.trialType),
        ruleKnown: show !== null && show !== undefined && trial !== undefined,
        entryStatus: stringField(entry, 'entryStatus', 'entry_status'),
        checkInStatus: stringField(entry, 'checkInStatus', 'check_in_status'),
        isScored: field(entry, 'isScored', 'is_scored') === true,
        resultStatus: stringField(entry, 'resultStatus', 'result_status'),
        faults: numberField(entry, 'totalFaults', 'total_faults'),
        points: numberField(entry, 'pointsEarned', 'points_earned'),
        time: numberField(entry, 'searchTimeSeconds', 'search_time_seconds'),
        tiebreak: numberField(entry, 'placementTiebreak', 'placement_tiebreak'),
      };
    });

  const result = applyLocalPlacements(entries, {
    unsyncedIds,
    offline,
    isNationals: show?.isNationals === true,
    state,
  });
  // A class that stopped being complete keeps its snapshot for the reconnect comparison, but it
  // has no results to show until it is complete again (MYK9-3162). Marked once.
  const toMark = result.reopened.filter(id => {
    const snapshot = state.snapshots[id];
    return snapshot !== undefined && snapshot.reopened !== true;
  });
  if (toMark.length > 0) {
    updateLocalPlacements(showId, current => {
      const snapshots = { ...current.snapshots };
      for (const id of toMark) {
        const snapshot = snapshots[id];
        if (snapshot && snapshot.reopened !== true) snapshots[id] = { ...snapshot, reopened: true };
      }
      return { ...current, snapshots };
    });
  }
  // The laptop may show (and print) placements only if it can keep what it showed, to compare
  // with the server later. Otherwise they are withheld, and the secretary is told why.
  if (Object.keys(result.snapshots).length > 0) {
    const kept =
      userId !== null &&
      updateLocalPlacements(showId, current => ({
        ...current,
        userId: current.userId ?? userId,
        snapshots: { ...current.snapshots, ...result.snapshots },
      }));
    if (!kept) {
      warnPlacementsNotKept();
      return new Map(
        [...result.placements.keys()].map(id => [
          id,
          { placement: null, tie: null, tiebreak: null },
        ])
      );
    }
  }
  return result.placements.size > 0 ? result.placements : null;
}

function patch<T extends object>(row: T, placements: Map<string, LocalPlacement>): T {
  const id = (row as { id?: unknown }).id;
  const placed = typeof id === 'string' ? placements.get(id) : undefined;
  if (!placed) return row;
  return {
    ...row,
    final_placement: placed.placement,
    placement_tie: placed.tie,
    placement_tiebreak: placed.tiebreak,
  };
}

/** The secretary entries read: the laptop's placements on the rows of an overlaid class. */
export async function withLocalPlacements(
  showId: string,
  replicated: readonly ReplicatedEntry[],
  data: SecretaryEntry[]
): Promise<SecretaryEntry[]> {
  const placements = await computeLocalPlacements(showId, replicated);
  return placements ? data.map(row => patch(row, placements)) : data;
}

/** The report reads (class, trial, show): the same placements on the printed sheets and labels. */
export async function withLocalPlacementRows<T extends object>(
  replicated: readonly ReplicatedEntry[],
  rows: T[]
): Promise<T[]> {
  const showId = replicated.find(entry => entry.showId)?.showId;
  if (!showId) return rows;
  const placements = await computeLocalPlacements(showId, replicated);
  if (!placements) return rows;
  // A tie still waiting for a coin flip has no winner yet: a printed sheet leaves it unplaced
  // rather than naming an arbitrary one (the screen shows the tie itself).
  const printable = new Map(
    [...placements].map(([id, placed]) => [
      id,
      placed.tie === 'unresolved' ? { ...placed, placement: null } : placed,
    ])
  );
  return rows.map(row => patch(row, printable));
}
