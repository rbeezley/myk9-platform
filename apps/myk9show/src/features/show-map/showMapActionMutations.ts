import { CLASS_STATUS, type CheckInStatus } from '@myk9/core';

import { createDatabaseError, supabase } from '@/services/database/supabaseClient';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { applyManualClassStatus } from '@/services/show-day/classStatusMutations';
import {
  updateReplicatedCheckInStatus,
  updateReplicatedDayOfScratch,
} from '@/services/show-day/checkInStatus';
import { logReplicatedEntryStatusChange } from '@/services/show-day/entryStatusAudit';
import { seatsTakenOnDevice, trialSpotsLeftOnDevice } from '@/services/show-day/seatsOnDevice';
import { generateUUID } from '@/utils/idUtils';
import { isEligibleMoveUpTarget } from '@/utils/moveUpEligibility';
import { isClassClosedToChange } from '@/utils/changeClassTargets';
import { reverseShowMapMoveUp } from './moveUpSupersession';
import { destinationEntryStatusFor } from './moveUpRequestStatuses';
import { MoveUpRpcError } from '@/services/replication/moveUpEntryRpc';
import { EntryStatus } from '@/types/show-registration-types';
import { canPullEntry } from '@/components/entries/management/checkInDesk/deskEditable';
import { getEntryStatusStateLabel } from '@/components/entries/management/reviewStateLabels';
import { ShowDayRefusal } from './showDayErrorCopy';
import { assertShowOpenForRestore } from './closedShowEntryRead';
import { getTrialRegistry } from '@/features/registries';

export interface ShowMapMoveUpInput {
  entryId: string;
  targetClassId: string;
  reason?: string | undefined;
  /**
   * MYK9-1265: the secretary's "Change class" goes to any not-complete class in
   * the show (`utils/changeClassTargets.ts`), so the move-up ladder is skipped.
   * Left off, the ladder applies: the exhibitor move-up REQUEST approval uses it.
   */
  anyOpenClass?: boolean | undefined;
  /**
   * MYK9-3139: there is no connection. Save the change on this device and send it when
   * the connection returns, instead of calling the server now.
   */
  queueWhenOffline?: boolean | undefined;
}

export interface ShowMapMoveUpUndoInput {
  originalEntryId: string;
  /**
   * The destination entry. It is all the reverse needs: the server follows
   * `moved_from_entry_id` from here to the source it must restore, so nothing
   * captured at move time can go stale in between (MYK9-640).
   */
  newEntryId: string;
}

export interface ShowMapMoveUpResult extends ShowMapMoveUpUndoInput {
  targetClassName: string | null;
  /** The change is saved on this device and not yet sent: the server has not confirmed it. */
  queued?: boolean;
}

export interface ShowMapHandlerMessageTarget {
  participantAuthUserId: string;
  handlerName: string | null;
  dogName: string | null;
  className: string | null;
}

export function sourceIdFromShowMapNodeId(nodeId: string, expectedType: string): string | null {
  const prefix = `${expectedType}:`;
  if (!nodeId.startsWith(prefix)) return null;
  const sourceId = nodeId.slice(prefix.length);
  return sourceId.length > 0 ? sourceId : null;
}

export async function markShowMapEntryCheckedIn(entryId: string): Promise<void> {
  await updateReplicatedCheckInStatus(entryId, 'checked-in');
}

function readEntryStatus(entry: Awaited<ReturnType<typeof replicatedEntriesTable.getEntryById>>) {
  return entry?.entryStatus ?? entry?.entry_status ?? entry?.status ?? null;
}

export async function markShowMapClassStarted(classId: string): Promise<void> {
  await applyManualClassStatus(classId, CLASS_STATUS.IN_PROGRESS);
}

export async function markShowMapClassComplete(classId: string): Promise<void> {
  await applyManualClassStatus(classId, CLASS_STATUS.COMPLETED);
}

export interface ShowMapScratchUndoInput {
  entryId: string;
  previousEntryStatus: string | null;
  previousCheckInStatus: string | null;
  previousSpecialRequests: string | null;
  previousWithdrawalReason: string | null;
  previousWithdrawalReasonCode: string | null;
}

/** `scratchShowMapEntry` found the entry already pulled. Matched by `code`, not by class. */
export class AlreadyPulledError extends Error {
  readonly code = 'already-pulled';
  constructor(readonly entryId: string) {
    super(`Entry ${entryId} is already pulled`);
    this.name = 'AlreadyPulledError';
  }
}

/** Undo of a Pull, but the entry is no longer in the state the Pull left it (changed since). */
export class PullSupersededError extends Error {
  readonly code = 'pull-superseded';
  constructor(readonly entryId: string) {
    super(`Entry ${entryId} changed after the pull`);
    this.name = 'PullSupersededError';
  }
}

/**
 * The day-of Pull (scratched, the same write as Entries' Pull, MYK9-918) with everything Undo
 * needs to put the entry back. Show Map and the Check-in desk (MYK9-1749) share it.
 */
export async function scratchShowMapEntry(
  entryId: string,
  reason: string | undefined,
  fallbackReason = 'Pulled from Show Map'
): Promise<ShowMapScratchUndoInput> {
  const currentEntry = await replicatedEntriesTable.getEntryById(entryId);
  const previousEntryStatus =
    currentEntry?.entryStatus ?? currentEntry?.entry_status ?? currentEntry?.status ?? null;
  const previousCheckInStatus =
    currentEntry?.checkInStatus ?? currentEntry?.check_in_status ?? null;
  const previousSpecialRequests =
    currentEntry?.specialRequests ?? currentEntry?.special_requests ?? null;
  const previousWithdrawalReason =
    currentEntry?.withdrawalReason ?? currentEntry?.withdrawal_reason ?? null;

  const previousWithdrawalReasonCode =
    currentEntry?.withdrawalReasonCode ?? currentEntry?.withdrawal_reason_code ?? null;

  // The stored entry is the authority, not the row the caller was looking at: a second Pull of a
  // dog already pulled would write over its reason and hand back an Undo that "restores" the
  // pulled state. Stop before writing.
  if (previousEntryStatus === 'scratched') throw new AlreadyPulledError(entryId);
  // A dog with a result is never pulled, and neither is an entry whose status is not one a Pull
  // applies to (MYK9-1990). A status this code does not know is not refused on its own; the UI
  // hides Pull for it.
  if (currentEntry) {
    const isScored = Boolean(currentEntry.isScored ?? currentEntry.is_scored);
    if (isScored) {
      throw new ShowDayRefusal(
        "This entry already has a result, so it can't be pulled. To change what happened, edit the result on Show Desk."
      );
    }
    const knownStatus = Object.values(EntryStatus).includes(previousEntryStatus as EntryStatus);
    if (knownStatus && !canPullEntry({ entryStatus: previousEntryStatus, isScored })) {
      throw new ShowDayRefusal(
        `This entry can't be pulled while it is ${getEntryStatusStateLabel(previousEntryStatus as EntryStatus).toLowerCase()}.`
      );
    }
  }

  const trimmed = reason?.trim();
  await updateReplicatedDayOfScratch(entryId, trimmed || fallbackReason);

  return {
    entryId,
    previousEntryStatus,
    previousCheckInStatus,
    previousSpecialRequests,
    previousWithdrawalReason,
    previousWithdrawalReasonCode,
  };
}

export async function undoShowMapScratch(input: ShowMapScratchUndoInput): Promise<void> {
  if (!input.previousEntryStatus) {
    throw createDatabaseError(
      new Error('Cannot undo this pull because the original entry status was not captured.'),
      'entries',
      'show_map_undo_scratch_restore'
    );
  }

  // Supersession (as the Entries Undo always had): only undo while the entry still holds the
  // status the Pull produced; otherwise this would stomp whoever changed it since.
  const current = await replicatedEntriesTable.getEntryById(input.entryId);
  const currentStatus = current?.entryStatus ?? current?.entry_status ?? current?.status ?? null;
  if (currentStatus !== 'scratched') throw new PullSupersededError(input.entryId);
  // A closed show cannot take a dog back (MYK9-2622); the Entries Undo has the same rule.
  await assertShowOpenForRestore(current?.showId, input.previousEntryStatus, ' Not undone.');

  const restoredCheckInStatus = (input.previousCheckInStatus ?? 'no-status') as CheckInStatus;
  await replicatedEntriesTable.updateEntry(input.entryId, {
    entryStatus: input.previousEntryStatus,
    entry_status: input.previousEntryStatus,
    checkInStatus: restoredCheckInStatus,
    check_in_status: restoredCheckInStatus,
    specialRequests: input.previousSpecialRequests,
    special_requests: input.previousSpecialRequests,
    withdrawalReason: input.previousWithdrawalReason,
    withdrawal_reason: input.previousWithdrawalReason,
    withdrawalReasonCode: input.previousWithdrawalReasonCode,
    withdrawal_reason_code: input.previousWithdrawalReasonCode,
  });

  await logReplicatedEntryStatusChange({
    entryId: input.entryId,
    fromStatus: 'scratched',
    toStatus: input.previousEntryStatus,
    action: 'restore_entry_status',
    metadata: {
      checkInStatus: restoredCheckInStatus,
    },
  });
}

function readNestedName(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const name = (value as Record<string, unknown>).name;
  return typeof name === 'string' && name.trim() ? name : null;
}

function readNestedString(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object') return null;
  const nestedValue = (value as Record<string, unknown>)[key];
  return typeof nestedValue === 'string' && nestedValue.trim() ? nestedValue : null;
}

function readMaybeRelatedObject(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    const first = value[0];
    return first && typeof first === 'object' ? (first as Record<string, unknown>) : null;
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function formatPersonName(person: Record<string, unknown> | null): string | null {
  if (!person) return null;
  const firstName = readNestedString(person, 'first_name');
  const lastName = readNestedString(person, 'last_name');
  return [firstName, lastName].filter(Boolean).join(' ').trim() || null;
}

function readDogName(value: unknown): string | null {
  return readNestedString(value, 'call_name') ?? readNestedString(value, 'name');
}

export async function getShowMapHandlerMessageTarget(
  entryId: string
): Promise<ShowMapHandlerMessageTarget> {
  const { data: entry, error } = await supabase
    .from('entries')
    .select(
      `
      id,
      handler,
      handler_id,
      handler_person:people!entries_handler_id_fkey (
        id,
        auth_user_id,
        first_name,
        last_name
      ),
      dog:dog_id (
        call_name,
        name
      ),
      class:class_id (
        name
      )
    `
    )
    .eq('id', entryId)
    .single();

  if (error || !entry) {
    throw createDatabaseError(
      error || new Error('Entry not found'),
      'entries',
      'show_map_message_handler_fetch'
    );
  }

  const record = entry as Record<string, unknown>;
  const handlerId = readNestedString(record, 'handler_id');
  if (!handlerId) {
    throw createDatabaseError(
      new Error('This entry does not have a handler assigned.'),
      'entries',
      'show_map_message_handler_fetch'
    );
  }

  const handler = readMaybeRelatedObject(record.handler_person);
  const participantAuthUserId = readNestedString(handler, 'auth_user_id');

  if (!participantAuthUserId) {
    throw createDatabaseError(
      new Error('This handler does not have a messaging account yet.'),
      'entries',
      'show_map_message_handler_fetch'
    );
  }

  return {
    participantAuthUserId,
    handlerName: formatPersonName(handler) ?? readNestedString(record, 'handler'),
    dogName: readDogName(record.dog),
    className: readNestedName(record.class),
  };
}

// INTENT: the move-up is a SHOW-DAY operation and stays on the replicated entry
// layer for its READS (source, classes, trial, capacity) so the secretary sees
// the same data offline. The WRITE is one server transaction — see
// `moveUpEntryViaRpc` for why the previous queued PAIR of writes had to go. With no
// connection it is queued as ONE write that makes the same call later (MYK9-3139).
export async function moveUpShowMapEntry({
  entryId,
  targetClassId,
  reason,
  anyOpenClass = false,
  queueWhenOffline = false,
}: ShowMapMoveUpInput): Promise<ShowMapMoveUpResult> {
  const currentEntry = await replicatedEntriesTable.getEntryById(entryId);

  if (!currentEntry) {
    throw new MoveUpRpcError('not-found', 'That entry no longer exists.');
  }

  const targetClass = await replicatedClassesTable.getClassById(targetClassId);
  if (!targetClass) {
    throw new MoveUpRpcError('not-found', 'That class no longer exists.');
  }

  // Enforce the move-up rule client-side: the registry level ladder lives in TS
  // (the registry is on the trial, not on a CHECK), so this is the layer that
  // can reason about it. The RPC owns everything a stale client must not be
  // trusted with — who may write, that the source is movable, and atomicity.
  const sourceClassId = currentEntry.classId ?? currentEntry.class_id ?? null;
  const sourceClass = sourceClassId
    ? await replicatedClassesTable.getClassById(sourceClassId)
    : null;
  if (!sourceClass) {
    throw new MoveUpRpcError('not-found', 'That entry\u2019s current class no longer exists.');
  }
  // Resolve the registry client-side too, from the source class's trial (a show's
  // trials always share one registry — scoping §7) — defaults to AKC if the trial
  // can't be resolved, matching getTrialRegistry's own fallback.
  const sourceTrialId = sourceClass.trialId ?? sourceClass.trial_id ?? null;
  const sourceTrial = sourceTrialId
    ? await replicatedTrialsTable.getTrialById(sourceTrialId)
    : null;
  const registryId = getTrialRegistry(sourceTrial).id;
  if (anyOpenClass) {
    if (isClassClosedToChange(targetClass.classStatus)) {
      throw new MoveUpRpcError('refused', `${targetClass.name} is no longer open for entries.`);
    }
  } else if (!isEligibleMoveUpTarget(sourceClass, targetClass, registryId)) {
    // Authored for the secretary, so thrown as a refusal rather than a
    // DatabaseError — the latter reaches production as "Something went wrong".
    throw new MoveUpRpcError(
      'refused',
      `${targetClass.name} is not a valid class to change to from ${sourceClass.name}. ` +
        'A class change must be to a higher level within the same element.'
    );
  }

  const targetEntries = await replicatedEntriesTable.getEntriesByClass(targetClassId);
  // INTENT: This is an offline-first local capacity guard. It can under-count if
  // the replica is incomplete; server sync/conflict review remains the backstop
  // for concurrent move-ups or stale devices.
  const pendingMoves = await replicatedEntriesTable.pendingMoveTargets();
  const acceptedCount = seatsTakenOnDevice([targetClassId], targetEntries, pendingMoves);
  const limit = targetClass.maxEntries ?? 999;
  if (acceptedCount >= limit) {
    throw new MoveUpRpcError('refused', `${targetClass.name} is full.`);
  }
  // MYK9-3672: a change into another trial needs a spot there; one inside a trial keeps its own.
  const targetTrialId = targetClass.trialId ?? targetClass.trial_id ?? null;
  if (targetTrialId && targetTrialId !== sourceTrialId) {
    const targetTrial = await replicatedTrialsTable.getTrialById(targetTrialId);
    if (targetTrial?.maxTotalEntries) {
      const trialClasses = await replicatedClassesTable.getClassesByTrial(targetTrialId);
      const trialEntries = await Promise.all(
        trialClasses.map(cls => replicatedEntriesTable.getEntriesByClass(cls.id))
      );
      const left = trialSpotsLeftOnDevice(
        targetTrial,
        trialClasses,
        trialEntries.flat(),
        pendingMoves
      );
      if (left === 0) {
        throw new MoveUpRpcError('refused', `${targetTrial.name || 'That trial'} is full.`);
      }
    }
  }

  const previousEntryStatus =
    currentEntry.entryStatus ?? currentEntry.entry_status ?? currentEntry.status ?? null;
  const newEntryId = generateUUID();

  if (queueWhenOffline) {
    // MYK9-3139: no connection. One queued write that makes the same server call later, so
    // the server's rules still apply when it arrives; see `queueMoveUpEntry`.
    await replicatedEntriesTable.queueMoveUpEntry({
      sourceEntryId: entryId,
      targetClassId: targetClass.id,
      newEntryId,
      reason,
    });
    await logReplicatedEntryStatusChange({
      entryId,
      fromStatus: previousEntryStatus,
      toStatus: 'moved',
      action: 'mark_entry_moved',
      reason,
      metadata: {
        targetClassName: targetClass.name,
        destinationEntryId: newEntryId,
        destinationEntryStatus: destinationEntryStatusFor(previousEntryStatus),
        queuedOffline: true,
      },
    });
    return {
      originalEntryId: entryId,
      newEntryId,
      targetClassName: targetClass.name,
      queued: true,
    };
  }

  // ONE server call. It inserts the money-neutral destination carrying
  // `moved_from_entry_id`, copies the check-in only when it is a check-in, and
  // marks the source `moved` — in a single transaction, so there is no window
  // in which the dog is entered twice or entered nowhere. It also refuses a
  // source that is pulled, withdrawn, scratched, absent or already moved.
  const destinationEntryId = await replicatedEntriesTable.moveUpEntryViaRpc({
    sourceEntryId: entryId,
    targetClassId,
    newEntryId,
    reason,
  });
  const destinationEntry = await replicatedEntriesTable.getEntryById(destinationEntryId);

  await logReplicatedEntryStatusChange({
    entryId,
    fromStatus: previousEntryStatus,
    toStatus: 'moved',
    action: 'mark_entry_moved',
    reason,
    metadata: {
      targetClassName: targetClass.name,
      destinationEntryId,
      destinationEntryStatus:
        readEntryStatus(destinationEntry) ?? destinationEntryStatusFor(previousEntryStatus),
    },
  });

  return {
    originalEntryId: entryId,
    newEntryId: destinationEntryId,
    targetClassName: targetClass.name,
  };
}

/**
 * The 8-second banner's Undo.
 *
 * It is the SAME operation as the durable "Move back" on the dialog, so it is
 * the same call: one server transaction that restores the source and removes
 * the destination. Before, the banner restored a status captured at move time
 * while the dialog restored the live one, and the banner's own path was two
 * uncompensated writes — if the second failed the dog was left with no live
 * entry at all.
 */
export async function undoShowMapMoveUp(input: ShowMapMoveUpUndoInput): Promise<void> {
  await reverseShowMapMoveUp(input.newEntryId);
}
