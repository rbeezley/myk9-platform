/**
 * MYK9-2479: cash and check payments recorded at the desk go through the upload queue, and only
 * through it. Each one is written on this device before any request (`queueDeskPayment`), under the
 * account captured when Save was pressed, and sent by the queue as that account. The server records
 * a client payment id once, so every resend is safe. Plan: docs/plan-offline-desk-payments-queue.md.
 */
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import {
  ledgerActionRpcArgs,
  type EnrollmentLedgerAction,
  type LedgerMethod,
} from '@/features/payments/showPaymentLedger';

import { DESK_PAYMENT_RPC, DESK_PAYMENT_TABLE, isDeskPaymentMutation } from './deskPaymentIds';

export { DESK_PAYMENT_RPC, DESK_PAYMENT_TABLE, isDeskPaymentMutation };
/** Fired on this window whenever this tab changes a desk payment on the device. */
export const DESK_PAYMENTS_CHANGED_EVENT = 'myk9:desk-payments-changed';

export type TypedDeskPayment = Extract<EnrollmentLedgerAction, { kind: 'payment' }> & {
  amount: number;
};

/** Where one saved payment stands on this device. */
export type DevicePaymentState = 'waiting' | 'stopped' | 'refused';

export interface DevicePayment {
  /** The queue entry's id. */
  mutationId: string;
  clientPaymentId: string;
  enrollmentId: string;
  showId: string | undefined;
  ownerId: string | undefined;
  state: DevicePaymentState;
  /** The server's code for the failure that stopped it. */
  errorCode: string | undefined;
  /** The server's words for that failure, as the queue kept them. */
  error: string | undefined;
  amount: number;
  method: LedgerMethod;
  receivedOn: string;
  reference: string | null;
}

export function isTypedDeskPayment(action: EnrollmentLedgerAction): action is TypedDeskPayment {
  return action.kind === 'payment' && typeof action.amount === 'number' && action.amount > 0;
}

function toDevicePayment(mutation: PendingMutation, failed: boolean): DevicePayment {
  const data = mutation.data;
  const state: DevicePaymentState = !failed
    ? 'waiting'
    : mutation.failureKind === 'permanent' && mutation.errorCode === '22023'
      ? 'refused'
      : 'stopped';
  return {
    mutationId: mutation.id,
    clientPaymentId: mutation.rowId,
    enrollmentId: String(data.p_enrollment_id ?? ''),
    showId: mutation.showId,
    ownerId: mutation.authUserId,
    state,
    errorCode: mutation.errorCode,
    error: mutation.error,
    amount: Number(data.p_amount),
    method: data.p_method === 'check' ? 'check' : 'cash',
    receivedOn: String(data.p_received_on ?? ''),
    reference: typeof data.p_reference === 'string' ? data.p_reference : null,
  };
}

/**
 * Every account's saved desk payments on this device, waiting and stopped, from ONE read of the
 * queue and its dead letters. No account lookup. Rejects when the device cannot be read: callers
 * treat that as unknown, never as "none".
 */
export async function readDeskPaymentsOnDevice(): Promise<DevicePayment[]> {
  const db = await databaseManager.getDatabase('MutationManager');
  const tx = db.transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readonly'
  );
  const [pending, failed] = (await Promise.all([
    tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).getAll(),
    tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).getAll(),
  ])) as [PendingMutation[], PendingMutation[]];
  await tx.done;
  return [
    ...pending.filter(isDeskPaymentMutation).map(m => toDevicePayment(m, false)),
    ...failed.filter(isDeskPaymentMutation).map(m => toDevicePayment(m, true)),
  ];
}

/** One queue entry: still waiting, stopped (with its record), or gone (acknowledged or removed). */
export async function readDeskPaymentEntry(
  mutationId: string
): Promise<{ state: 'waiting' } | { state: 'failed'; payment: DevicePayment } | { state: 'gone' }> {
  const db = await databaseManager.getDatabase('MutationManager');
  const tx = db.transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readonly'
  );
  const [pending, failed] = (await Promise.all([
    tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).get(mutationId),
    tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).get(mutationId),
  ])) as [PendingMutation | undefined, PendingMutation | undefined];
  await tx.done;
  if (pending) return { state: 'waiting' };
  if (failed) return { state: 'failed', payment: toDevicePayment(failed, true) };
  return { state: 'gone' };
}

/** The account the device's saved sign-in holds, read synchronously; null when none is saved. */
export function deviceAccount(): string | null {
  return mutationManager.readPersistedOwner();
}

export function announceDeskPaymentsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DESK_PAYMENTS_CHANGED_EVENT));
}

/**
 * Writes the payment on this device for `ownerId` and nobody else. Throws
 * `QueueOwnerChangedError` (writing nothing) when the saved sign-in is not that account.
 */
export async function queueDeskPayment(input: {
  ownerId: string;
  enrollmentId: string;
  showId: string | undefined;
  payment: TypedDeskPayment;
}): Promise<string> {
  const mutationId = await mutationManager.queueMutationAsOwner(input.ownerId, {
    tableName: DESK_PAYMENT_TABLE,
    operation: 'INSERT',
    rowId: input.payment.clientPaymentId,
    data: ledgerActionRpcArgs(input.enrollmentId, input.payment),
    rpc: { name: DESK_PAYMENT_RPC },
    ...(input.showId !== undefined ? { showId: input.showId } : {}),
  });
  announceDeskPaymentsChanged();
  return mutationId;
}

const tabLocks = new Map<string, Promise<unknown>>();

/**
 * One desk ledger action at a time per entry form, across this browser's tabs (Web Locks), so a
 * form-wide change and a new saved payment never interleave. Without Web Locks, one at a time in
 * this tab.
 */
export async function withDeskLedgerLock<T>(enrollmentId: string, run: () => Promise<T>) {
  const name = `myk9-desk-ledger:${enrollmentId}`;
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks?.request) return (await locks.request(name, () => run())) as T;
  const previous = tabLocks.get(name) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(run);
  tabLocks.set(name, next);
  try {
    return await next;
  } finally {
    if (tabLocks.get(name) === next) tabLocks.delete(name);
  }
}

/** Why a form-wide change cannot run now, or null when nothing on this device holds it. */
export type DeskLedgerHold = 'own' | 'other-account' | 'unknown' | null;

export const DESK_HOLD_MESSAGE: Record<Exclude<DeskLedgerHold, null>, string> = {
  own: 'A payment for this form is saved on this device and not confirmed yet. Wait until it is confirmed.',
  'other-account':
    'This device cannot confirm a payment for this form that was saved under another account. That account needs to sign in on this device.',
  unknown:
    'Payments saved on this device could not be read, so this cannot be changed now. Restart the app and try again.',
};

/** The hold for one form, from a fresh device read. Call it inside `withDeskLedgerLock`. */
export async function readDeskLedgerHold(enrollmentId: string): Promise<DeskLedgerHold> {
  let payments: DevicePayment[];
  try {
    payments = await readDeskPaymentsOnDevice();
  } catch {
    return 'unknown';
  }
  const forForm = payments.filter(p => p.enrollmentId === enrollmentId);
  if (forForm.length === 0) return null;
  const me = deviceAccount();
  return forForm.some(p => p.ownerId !== me) ? 'other-account' : 'own';
}
