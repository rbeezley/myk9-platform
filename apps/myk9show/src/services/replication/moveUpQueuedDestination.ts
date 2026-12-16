import type { ReplicatedEntry } from './ReplicatedEntriesTable.mapper';
import type { ReplicatedClass } from './ReplicatedClassesTable';

/**
 * The request statuses a move-up fulfils the moment it runs. `move_up_entry`
 * writes the destination as plain 'confirmed' for these, so an exhibitor's
 * request against the OLD class never becomes a pending request against a class
 * they never entered. Kept in step with the CASE in the function's INSERT
 * (migration 20261004064300) and MOVE_UP_REQUEST_STATUSES.
 */
const REQUEST_STATUSES: ReadonlySet<string> = new Set([
  'move-up-requested',
  'move_up_requested',
  'scratch-requested',
  'scratch_requested',
]);

export interface QueuedMoveUpDestinationInput {
  newEntryId: string;
  /** The class the dog moves into: every class-derived field comes from it, never from the source. */
  targetClass: ReplicatedClass;
  /** The trial of the class the dog leaves: a check-in travels only within one trial. */
  sourceTrialId: string | undefined;
  /** The "Moved up from class ..." note the server writes. */
  note: string;
}

/**
 * The destination row this device shows while a move-up waits to be sent: what
 * `move_up_entry` will insert, so the dog appears in the new class at once. It is
 * a local-only INSERT with its own queued write, so a sync never removes it and
 * later work on the dog queues after it; the server's row replaces it when sent.
 *
 * The server is the authority, so this mirrors the function's INSERT (migration
 * 20261207053300): the approval state travels (request statuses become
 * 'confirmed'), a check-in travels only as a check-in and only within the same
 * trial, and the row is money-neutral (no fee, nothing paid), because the money
 * stays on the source entry (MYK9-639). Class-derived fields come from the target
 * class; source-only fields the function does not copy are dropped.
 */
export function buildQueuedMoveUpDestination(
  source: ReplicatedEntry,
  input: QueuedMoveUpDestinationInput
): ReplicatedEntry {
  const { targetClass } = input;
  const targetTrialId = targetClass.trialId ?? targetClass.trial_id ?? undefined;
  const sourceStatus = source.entryStatus ?? source.entry_status ?? source.status ?? '';
  const entryStatus = REQUEST_STATUSES.has(sourceStatus) ? 'confirmed' : sourceStatus;
  const checkIn = source.checkInStatus ?? source.check_in_status;
  const sameTrial = targetTrialId !== undefined && targetTrialId === input.sourceTrialId;
  const checkInStatus = checkIn === 'checked-in' && sameTrial ? 'checked-in' : 'no-status';
  const seconds = (value: number | undefined) => (value ? String(value) : undefined);

  return {
    ...source,
    id: input.newEntryId,
    classId: targetClass.id,
    class_id: targetClass.id,
    trialId: targetTrialId,
    trial_id: targetTrialId,
    // Class-derived: the target's, not the class the dog left.
    element: targetClass.element,
    level: targetClass.level,
    areas: targetClass.areaCount,
    timeLimit: seconds(targetClass.timeLimitSeconds),
    timeLimit2: seconds(targetClass.timeLimitArea2Seconds),
    timeLimit3: seconds(targetClass.timeLimitArea3Seconds),
    entryStatus,
    entry_status: entryStatus,
    status: entryStatus,
    checkInStatus,
    check_in_status: checkInStatus,
    specialRequests: input.note,
    special_requests: input.note,
    movedFromEntryId: source.id,
    moved_from_entry_id: source.id,
    // Money-neutral, exactly as the server inserts it.
    paymentStatus: 'pending',
    entryFee: 0,
    totalFees: 0,
    paymentMethod: undefined,
    paymentReference: null,
    payment_reference: null,
    paymentReceivedOn: null,
    payment_received_on: null,
    paymentNotes: null,
    payment_notes: null,
    cardPaid: false,
    card_paid: false,
    discountAmount: 0,
    discount_amount: 0,
    refundAmount: undefined,
    refund_amount: undefined,
    refundedAt: undefined,
    refunded_at: undefined,
    stripePaymentIntentId: undefined,
    stripe_payment_intent_id: undefined,
    // Source-only: the function does not copy these.
    comped: undefined,
    compedReason: undefined,
    comped_reason: undefined,
    moveUpRequested: undefined,
    move_up_requested: undefined,
    // A new row, never run: nothing of the source's run state travels.
    runOrder: undefined,
    isInRing: false,
    is_in_ring: false,
    _version: 1,
    _lastModified: new Date(),
    _syncStatus: 'pending',
    _localOnly: true,
  } as ReplicatedEntry;
}
