import {
  placesInLine,
  compareByRunOrder,
  findInRingEntry,
  isInRingEntry,
  pendingByRunOrder,
  type RunQueueEntry,
} from '@myk9/ringside/run-queue';

import {
  toRunOrderRow,
  type RunOrderRow,
  type NotRunningState,
} from '../../../../../../supabase/functions/_shared/runOrder';
import { NEXT_UP_PREVIEW_LIMIT } from '@/features/at-show/atShowNextUpPreview';
import { isUnresolvedTie } from '@myk9/core';
import { resultStatusLabel } from '@/components/common/resultStatusLabel';
import {
  isAccountedFor,
  isExpectedEntry,
  isNonRunningEntry,
  isRunnableEntry,
  isPulledEntry,
  type EntryAccountingFields,
} from '@/features/_shared/entryAccounting';
import {
  formatStoredRunTime,
  isRanResultStatus,
  storedPlacement,
} from '@/features/_shared/runResultFacts';
import { isHeldEntry } from '@/features/dogs/identity';
import { isPendingEntryStatus } from '@/features/entry-operations/classEntryBreakdown';
import { deskStatusEditableFor } from '@/components/entries/management/checkInDesk/deskEditable';
import { deskLockedReason } from '@/components/entries/management/checkInDesk/deskStatus';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { mapClassEntryStatus } from '@/utils/entryManagementUtils';
import type { CheckInStatus } from '@/types/check-in-types';

import { getShowMapNodeId } from '../showMapTree';
import type { ShowMapDisplayStatus, ShowMapEntryDisplay, ShowMapTree } from '../showMapTypes';

/** Where a dog stands in its class, from the shared entry-accounting and run-queue rules. */
export type ClassEntryState =
  'waiting' | 'in-ring' | 'scored' | 'pulled' | 'withdrawn' | 'absent' | 'pending';

/** The stored run facts of a scored dog, formatted by the run sheet's helpers. */
export interface ClassEntryRunFacts {
  /** Faults and times mean something only for a dog that ran (Q or NQ). */
  ran: boolean;
  faults: number;
  timeStr: string;
  /** Empty when the class has no element time. */
  elementTimeStr: string;
  /** The server-calculated placement, or null while the class is not fully scored. */
  placement: number | null;
  /**
   * An unresolved ribbon tie (MYK9-2803): the coin flip is unrecorded, so `placement` is only an
   * arbitrary order that must not show as decided.
   */
  tied?: true | undefined;
}

/**
 * One dog in a class, as the Show Desk entries table and the schedule card read it. Which
 * dogs are listed and counted is `entryAccounting` (the same set as the class's `entryCount`), the
 * order and place in line are the `runQueue` rules. The only rules held here are display ones: which
 * non-running dogs are still listed (`isListed`) and the label each dog gets (`stateOf`). The labels
 * are this table's own (Scored, Waiting); `classifyEntryRunStatus` words them differently.
 */
export interface SecretaryCockpitClassEntry {
  nodeId: string;
  /** The run queue's view of this row: what `isInRingEntry`, `findInRingEntry` and
   * `pendingByRunOrder` read, so the tile and the table agree with Ringside. */
  queue: RunQueueEntry;
  /** The entry row's id: what the Check-in desk's status write is keyed on. */
  entryId: string;
  /** The stored check-in status, `no-status` when none is recorded. */
  checkInValue: CheckInStatus;
  /** The Check-in desk may set this class's status (`deskStatusEditableFor`). */
  deskEditable: boolean;
  /** Why a row that cannot be changed stays locked (scored, in the ring), as on the desk. */
  lockedReason: string | null;
  armband?: string | undefined;
  dogName: string;
  breed?: string | undefined;
  handler?: string | undefined;
  /** `/dogs/:id` and `/people/:id` for the entry's dog and handler; absent when the id is unknown. */
  dogHref?: string | undefined;
  handlerHref?: string | undefined;
  checkIn?: ShowMapDisplayStatus | undefined;
  state: ClassEntryState;
  /**
   * Why the dog will not run, from the shared run-order row (R1-a precedence, MYK9-2630): the word
   * the row shows. Rows with a reason list below the runners, as on the check-in sheet. `state`
   * keeps the facts the counts and the row's actions read.
   */
  notRunning?: NotRunningState | null | undefined;
  /** In the expected set: counted as entered, and as scored or still to run. */
  counted: boolean;
  /** Runnable, not yet in the ring, and not checked in. */
  notCheckedIn: boolean;
  /** 1-based place in line; null once the dog is scored, in the ring, pulled or withdrawn. */
  place: number | null;
  /** The recorded result as the other screens abbreviate it (Q, NQ, ABS, ...), or null. */
  result: string | null;
  /** The scored dog's time, faults, element time and placement; null for any other dog. */
  runFacts?: ClassEntryRunFacts | null | undefined;
  /**
   * MYK9-2010: a dog that is pulled or withdrawn and still holds a score (the judge saved it
   * while the secretary was pulling the dog). Never written anywhere: the pair is the flag.
   * Names what happened and the score, for the secretary to keep the pull or put the dog back.
   */
  scoredAfterRemoval?: string | null | undefined;
}

/** A dog held for a registration number: off the run list, but still in the class. */
export interface HeldClassEntry {
  entryId: string;
  armband: SecretaryCockpitClassEntry['armband'];
  dogName: SecretaryCockpitClassEntry['dogName'];
  state: 'waiting' | 'in-ring';
  /** Still owes a result, so the server cannot complete the class or place it (MYK9-3732). */
  holdsClassOpen: boolean;
  markedAbsent: boolean;
  /** Not accepted yet, so it is not one to mark absent from here. */
  awaitingApproval: boolean;
}

function accountingFields(display: ShowMapEntryDisplay): EntryAccountingFields {
  return {
    entry_status: display.entryStatus,
    check_in_status: display.checkInStatus,
    is_scored: display.isScored,
    result_status: display.resultStatus,
    deleted_at: display.deletedAt ?? null,
  };
}

/** Listed in the table: the expected set, plus dogs that will not run (shown with their status). */
function isListed(
  fields: EntryAccountingFields,
  entryStatus: string | undefined,
  awaitingRegistrationNumber: boolean | undefined
): boolean {
  if (fields.deleted_at != null) return false;
  // A dog awaiting its registration number cannot run, so it is not on the table to be checked in
  // or scored (MYK9-1162, the rule the class run sheet applied). It is not counted here either.
  if (isHeldEntry({ ...fields, awaitingRegistrationNumber })) return false;
  // MYK9-2376: an entry awaiting approval lists too, muted and labeled Pending with no run order,
  // so a secretary never wonders why a dog is missing. Rejected and moved never list.
  if (entryStatus && isPendingEntryStatus(entryStatus)) return true;
  return isExpectedEntry(fields) || isNonRunningEntry(fields) || isPulledEntry(fields);
}

function checkInOf(fields: EntryAccountingFields): string {
  return fields.check_in_status?.trim().toLowerCase() || 'no-status';
}

function stateOf(
  fields: EntryAccountingFields,
  entryStatus: string,
  queue: RunQueueEntry
): ClassEntryState {
  if (entryStatus === 'withdrawn') return 'withdrawn';
  if (isPendingEntryStatus(entryStatus)) return 'pending';
  if (isPulledEntry(fields)) return 'pulled';
  if (!isExpectedEntry(fields)) return 'absent';
  if (isAccountedFor(fields)) return 'scored';
  return isInRingEntry(queue) ? 'in-ring' : 'waiting';
}

/** A result shows only for a dog that ran: `pending` is the unscored default, and a pulled or
 * withdrawn dog's result was recorded before the pull (MYK9-1258). */
function recordedResult(state: ClassEntryState, resultStatus: string | undefined): string | null {
  const status = resultStatus?.trim().toLowerCase();
  if (state !== 'scored' || !status || status === 'pending') return null;
  return resultStatusLabel(status);
}

/** The run sheet's facts for a dog that is scored in this class, read from the same entry row. */
function runFactsOf(
  state: ClassEntryState,
  display: ShowMapEntryDisplay
): ClassEntryRunFacts | null {
  if (state !== 'scored') return null;
  return {
    ran: isRanResultStatus(display.resultStatus),
    faults: display.totalFaults ?? 0,
    timeStr: formatStoredRunTime(display.searchTimeSeconds),
    elementTimeStr: formatStoredRunTime(display.elementTimeSeconds),
    placement: storedPlacement(display.finalPlacement),
    ...(isUnresolvedTie(display.placementTie) && { tied: true as const }),
  };
}

/** "Scored after being pulled: Qualified" for a pulled or withdrawn dog that holds a score. */
function scoredAfterRemovalOf(state: ClassEntryState, display: ShowMapEntryDisplay): string | null {
  if (!display.isScored || (state !== 'pulled' && state !== 'withdrawn')) return null;
  const status = display.resultStatus?.trim().toLowerCase();
  const score = status && status !== 'pending' ? resultStatusLabel(status) : null;
  // Pulled: the plan's wording. Withdrawn: the fields do not say which came first.
  const what = state === 'pulled' ? 'Scored after being pulled' : 'Withdrawn, and holds a score';
  if (!score) return what;
  // MYK9-3790: the server gives a held dog no placement.
  return status === 'qualified' ? `${what}: ${score}. Placement held.` : `${what}: ${score}`;
}

/** The run queue's view of a row: the shared run-order row (`toRunOrderRow`, MYK9-2630), so
 * membership, the held test, the armband label and the not-running word are decided once. */
function queueRowOf(nodeId: string, display: ShowMapEntryDisplay): RunOrderRow {
  return toRunOrderRow({
    id: nodeId,
    runOrder: display.runOrder ?? null,
    armband: display.armband,
    entryStatus: display.entryStatus,
    // NULL is the column default, as the replicated mapper, notifications and the server read it
    // (MYK9-995), so the cold-replica PostgREST fallback agrees with the replica.
    checkInStatus: display.checkInStatus ?? 'no-status',
    resultStatus: display.resultStatus,
    isScored: display.isScored,
    isInRing: display.isInRing,
    deleted: display.deletedAt != null,
    held: display.awaitingRegistrationNumber,
  });
}

export function classEntriesForClass(
  classId: string,
  tree: ShowMapTree
): SecretaryCockpitClassEntry[] {
  const childIds = tree.childIdsByParentId[getShowMapNodeId('class', classId)] ?? [];
  const listed: {
    queue: RunQueueEntry;
    fields: EntryAccountingFields;
    entry: Omit<SecretaryCockpitClassEntry, 'place'>;
  }[] = [];
  for (const childId of childIds) {
    const node = tree.nodesById[childId];
    if (!node || node.type !== 'entry' || !node.entryDisplay) continue;
    const display = node.entryDisplay;
    const fields = accountingFields(display);
    const entryStatus = display.entryStatus?.trim().toLowerCase();
    if (!isListed(fields, entryStatus, display.awaitingRegistrationNumber)) continue;
    const queue = queueRowOf(node.id, display);
    const state = stateOf(fields, entryStatus ?? '', queue);
    // An entry awaiting approval is listed but never counted as entered (MYK9-2376).
    const counted = state !== 'pending' && isExpectedEntry(fields);
    const checkInValue = (display.checkInStatus ?? 'no-status') as CheckInStatus;
    const deskEditable =
      deskStatusEditableFor({
        entryStatus: mapEntryStatus(display.entryStatus),
        classStatus: mapClassEntryStatus(display.entryStatus),
        checkInStatus: checkInValue,
        isScored: display.isScored,
      }) && state !== 'pending';
    listed.push({
      queue,
      fields,
      entry: {
        nodeId: node.id,
        queue,
        entryId: node.id.slice(getShowMapNodeId('entry', '').length),
        checkInValue,
        deskEditable,
        lockedReason:
          state === 'pending'
            ? 'Awaiting approval, so it cannot be checked in yet'
            : deskLockedReason({ isScored: display.isScored ?? null }, checkInValue, deskEditable),
        armband: display.armband,
        dogName: display.dogName,
        breed: display.breed,
        handler: display.handler,
        dogHref: display.dogHref,
        handlerHref: display.handlerHref,
        checkIn: node.checkInStatus,
        state,
        notRunning: queue.notRunning,
        counted,
        notCheckedIn: state === 'waiting' && counted && checkInOf(fields) === 'no-status',
        result: recordedResult(state, display.resultStatus),
        runFacts: runFactsOf(state, display),
        scoredAfterRemoval: scoredAfterRemovalOf(state, display),
      },
    });
  }
  // Dogs that will not run list below the running ones, in run order, with no place in line: the
  // check-in sheet's order (`compareCheckInEntries`, MYK9-2630).
  const group = (row: (typeof listed)[number]) => Number(row.entry.notRunning != null);
  listed.sort((a, b) => group(a) - group(b) || compareByRunOrder(a.queue, b.queue));
  const places = placesInLine(listed.map(row => row.queue));
  return listed.map(row => ({ ...row.entry, place: places.get(row.queue.id) ?? null }));
}

/**
 * How many of the class's entries the tree left out (its preview cap). Show Desk builds an
 * uncapped tree, so this is 0 there; it is kept so a capped tree can never look complete.
 */
export function hiddenEntryCount(classId: string, tree: ShowMapTree): number {
  const classNode = tree.nodesById[getShowMapNodeId('class', classId)];
  if (!classNode) return 0;
  const shown = (tree.childIdsByParentId[classNode.id] ?? []).filter(
    id => tree.nodesById[id]?.type === 'entry'
  ).length;
  return Math.max(0, classNode.childrenCount - shown);
}

/** The run status as the table shows it. */
export function runStatusDisplay(entry: SecretaryCockpitClassEntry): {
  label: string;
  kind: ShowMapDisplayStatus['kind'];
  /** Drawn as a dashed outline: the dog is expected but has not turned up yet. */
  outlined?: true;
} {
  // A dog that will not run reads the shared word, whatever its state (MYK9-2630).
  if (entry.notRunning) return { label: NOT_RUNNING_LABEL[entry.notRunning], kind: 'muted' };
  switch (entry.state) {
    case 'scored':
      return { label: 'Scored', kind: 'complete' };
    case 'in-ring':
      return { label: 'In ring', kind: 'active' };
    case 'pulled':
    case 'withdrawn':
    case 'pending':
    case 'absent':
      return { label: NOT_RUNNING_LABEL[entry.state], kind: 'muted' };
    case 'waiting':
      return entry.notCheckedIn
        ? { label: 'Not checked in', kind: 'neutral', outlined: true }
        : { label: 'Waiting', kind: 'neutral' };
  }
}

const NOT_RUNNING_LABEL: Record<NotRunningState, string> = {
  withdrawn: 'Withdrawn',
  absent: 'Absent',
  pulled: 'Pulled',
  pending: 'Pending',
};

/** Why a class's run list is empty (`populated` when it is not). */
export type ClassEntriesEmptyReason = 'populated' | 'not-loaded' | 'all-held' | 'filtered' | 'none';

/**
 * Why the entries table has no rows, worked out once so the table and the In ring tile agree
 * (MYK9-2592). Held entries (awaiting a registration number) are counted in `entryCount` but left
 * off the run list, so an empty list with held entries is `all-held`, never "not loaded".
 * `filtered` is a class that counts none, whose rows the tree still holds but off the run list
 * (moved out, not accepted). `not-loaded` is only an empty list whose class says it has entries,
 * none of them held.
 */
export function entriesEmptyReason(
  entries: readonly SecretaryCockpitClassEntry[],
  entryCount: number | null | undefined,
  heldCount: number,
  filteredCount = 0
): ClassEntriesEmptyReason {
  if (entries.length > 0) return 'populated';
  if (heldCount > 0) return 'all-held';
  if (entryCount === 0) return filteredCount > 0 ? 'filtered' : 'none';
  return 'not-loaded';
}

/**
 * How many entry rows the tree holds for the class that the table leaves out (moved out, not
 * accepted): in the tree, but neither listed nor counted (MYK9-2592). Held entries are counted
 * by `heldClassEntries`, never here.
 */
export function filteredEntryCount(classId: string, tree: ShowMapTree): number {
  const childIds = tree.childIdsByParentId[getShowMapNodeId('class', classId)] ?? [];
  let filtered = 0;
  for (const childId of childIds) {
    const display = tree.nodesById[childId]?.entryDisplay;
    if (!display || display.deletedAt != null) continue;
    const entryStatus = display.entryStatus?.trim().toLowerCase();
    // The table's own rule: a held row is also unlisted, but it is counted as held, not here.
    if (isListed(accountingFields(display), entryStatus, display.awaitingRegistrationNumber))
      continue;
    if (
      !isHeldEntry({
        ...accountingFields(display),
        awaitingRegistrationNumber: display.awaitingRegistrationNumber,
      })
    )
      filtered += 1;
  }
  return filtered;
}

/**
 * The class's entries held for a registration number (not on the run list), in armband order.
 * Read from the same tree and the same rule (`isListed`) that decides what the table lists.
 */
export function heldClassEntries(classId: string, tree: ShowMapTree): HeldClassEntry[] {
  const childIds = tree.childIdsByParentId[getShowMapNodeId('class', classId)] ?? [];
  const held: HeldClassEntry[] = [];
  for (const childId of childIds) {
    const display = tree.nodesById[childId]?.entryDisplay;
    if (!display || display.deletedAt != null) continue;
    const fields = accountingFields(display);
    if (!isHeldEntry({ ...fields, awaitingRegistrationNumber: display.awaitingRegistrationNumber }))
      continue;
    const entryStatus = display.entryStatus?.trim().toLowerCase();
    held.push({
      entryId: childId.slice(getShowMapNodeId('entry', '').length),
      armband: display.armband,
      dogName: display.dogName,
      state: display.isInRing || checkInOf(fields) === 'in-ring' ? 'in-ring' : 'waiting',
      holdsClassOpen: isRunnableEntry(fields),
      markedAbsent: display.resultStatus?.trim().toLowerCase() === 'absent',
      awaitingApproval: entryStatus !== undefined && isPendingEntryStatus(entryStatus),
    });
  }
  return held.sort((a, b) =>
    (a.armband ?? '').localeCompare(b.armband ?? '', undefined, { numeric: true })
  );
}

/**
 * Who is in the ring and who runs next, by the shared run-queue rule Ringside reads. A row that is
 * not expected to run is folded to `pulled` in its queue entry, so no second filter is needed.
 * The In ring tile and the schedule card both read this, so they always name the same dogs.
 */
export function runQueuePreview(entries: readonly SecretaryCockpitClassEntry[]): {
  inRing: SecretaryCockpitClassEntry | undefined;
  nextUp: SecretaryCockpitClassEntry[];
} {
  const byId = new Map(entries.map(entry => [entry.queue.id, entry]));
  const queue = entries.map(entry => entry.queue);
  const inRingQueued = findInRingEntry(queue);
  return {
    inRing: inRingQueued ? byId.get(inRingQueued.id) : undefined,
    nextUp: pendingByRunOrder(queue)
      .slice(0, NEXT_UP_PREVIEW_LIMIT)
      .flatMap(queued => byId.get(queued.id) ?? []),
  };
}

export interface ClassEntryCounts {
  entered: number;
  scored: number;
  notCheckedIn: number;
}

/**
 * The counts the schedule card uses (scored over entered, not checked in), from the same rows.
 * Entered is the expected set (the class's `entryCount`).
 */
export function countClassEntries(
  entries: readonly SecretaryCockpitClassEntry[]
): ClassEntryCounts {
  const counts: ClassEntryCounts = { entered: 0, scored: 0, notCheckedIn: 0 };
  for (const entry of entries) {
    if (!entry.counted) continue;
    counts.entered += 1;
    if (entry.state === 'scored') counts.scored += 1;
    if (entry.notCheckedIn) counts.notCheckedIn += 1;
  }
  return counts;
}
