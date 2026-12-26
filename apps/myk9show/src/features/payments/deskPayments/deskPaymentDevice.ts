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

import {
  DESK_ENTRY_PAYMENT_RPC,
  DESK_PAYMENT_RPC,
  DESK_PAYMENT_TABLE,
  isDeskPaymentMutation,
} from './deskPaymentIds';

import { isPaymentForForm, type DeskForm } from './deskPaymentForm';

export { DESK_PAYMENT_RPC, DESK_PAYMENT_TABLE, isDeskPaymentMutation, isPaymentForForm };
export type { DeskForm };
const ENTRIES_TABLE = 'entries';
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
  /** Empty for a payment named by its entry (MYK9-2481). */
  enrollmentId: string;
  /** MYK9-2481: the late entry a payment was saved on before that entry had a form. */
  entryId: string | undefined;
  /**
   * MYK9-2481: waiting behind its late entry, whose own save stopped (or waits on a write that
   * stopped). It sends once the entry is saved; if the entry is discarded instead, the server
   * refuses it and its line offers Remove.
   */
  entryNotSaved: boolean;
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

function toDevicePayment(
  mutation: PendingMutation,
  failed: boolean,
  stoppedIds: ReadonlySet<string> = new Set()
): DevicePayment {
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
    entryId: typeof data.p_entry_id === 'string' ? data.p_entry_id : undefined,
    entryNotSaved: !failed && (mutation.dependsOn ?? []).some(id => stoppedIds.has(id)),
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
  const stoppedIds = blockedMutationIds(pending, failed);
  return [
    ...pending.filter(isDeskPaymentMutation).map(m => toDevicePayment(m, false, stoppedIds)),
    ...failed.filter(isDeskPaymentMutation).map(m => toDevicePayment(m, true)),
  ];
}

/**
 * Every queue entry that cannot send on its own: each stopped one, and each waiting one that
 * depends, directly or through other waiting entries, on a stopped one. A late entry held by a
 * stopped waiver or dog write holds its payment too (MYK9-2481).
 */
function blockedMutationIds(
  pending: readonly PendingMutation[],
  failed: readonly PendingMutation[]
): Set<string> {
  const blocked = new Set(failed.map(m => m.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const mutation of pending) {
      if (blocked.has(mutation.id)) continue;
      if ((mutation.dependsOn ?? []).some(id => blocked.has(id))) {
        blocked.add(mutation.id);
        grew = true;
      }
    }
  }
  return blocked;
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

/** The late entry a payment on a form-less card is recorded through (MYK9-2481). */
export function formlessEntryId(form: DeskForm): string | undefined {
  return form.enrollmentId ? undefined : form.entryIds[0];
}

/**
 * What the queue sends. A form the server knows is named by its id. A late entry saved on this
 * device before it had a form (MYK9-2481) is named by the entry, and the payment waits behind the
 * entry's own unsent writes, so it never reaches the server before the entry does.
 */
async function deskPaymentSend(form: DeskForm, payment: TypedDeskPayment) {
  const entryId = formlessEntryId(form);
  if (!entryId) {
    return {
      data: ledgerActionRpcArgs(form.enrollmentId, payment),
      rpc: { name: DESK_PAYMENT_RPC },
    };
  }
  return {
    data: {
      p_entry_id: entryId,
      p_amount: payment.amount,
      p_method: payment.method,
      p_received_on: payment.receivedOn,
      p_reference: payment.reference?.trim() || null,
      p_client_payment_id: payment.clientPaymentId,
    },
    rpc: { name: DESK_ENTRY_PAYMENT_RPC },
    dependsOn: await readUnsentEntryWriteIds(entryId),
  };
}

/**
 * Every write of this entry still on the device, waiting or stopped, from ANY account (one read
 * of the queue and its dead letters). An entry saved by another account holds the payment until
 * that account sends it, instead of the payment reaching the server before its entry.
 */
async function readUnsentEntryWriteIds(entryId: string): Promise<string[]> {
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
  return [...pending, ...failed]
    .filter(m => m.tableName === ENTRIES_TABLE && String(m.rowId) === entryId)
    .map(m => m.id);
}

/**
 * Writes the payment on this device for `ownerId` and nobody else. Throws
 * `QueueOwnerChangedError` (writing nothing) when the saved sign-in is not that account.
 */
export async function queueDeskPayment(input: {
  ownerId: string;
  form: DeskForm;
  showId: string | undefined;
  payment: TypedDeskPayment;
}): Promise<string> {
  const send = await deskPaymentSend(input.form, input.payment);
  const mutationId = await mutationManager.queueMutationAsOwner(input.ownerId, {
    tableName: DESK_PAYMENT_TABLE,
    operation: 'INSERT',
    rowId: input.payment.clientPaymentId,
    ...send,
    ...(input.showId !== undefined ? { showId: input.showId } : {}),
  });
  announceDeskPaymentsChanged();
  return mutationId;
}

const tabLocks = new Map<string, Promise<unknown>>();

/** The form's lock names: its id and (MYK9-2481) each of its entries, sorted so locks nest in one order. */
function deskLedgerLockNames(form: DeskForm): string[] {
  const keys = [form.enrollmentId, ...form.entryIds.map(id => `entry:${id}`)].filter(Boolean);
  return [...new Set(keys)].sort().map(key => `myk9-desk-ledger:${key}`);
}

/**
 * One desk ledger action at a time per entry form, across this browser's tabs (Web Locks), so a
 * form-wide change and a new saved payment never interleave. The form's id and each of its
 * entries are locked (MYK9-2481), so a payment saved on a late entry before it had a form and a
 * change to the form it joined share a lock. Without Web Locks, one at a time in this tab.
 */
export function withDeskLedgerLock<T>(form: DeskForm, run: () => Promise<T>): Promise<T> {
  return withLockNames(deskLedgerLockNames(form), run);
}

function withLockNames<T>(names: string[], run: () => Promise<T>): Promise<T> {
  const [first, ...rest] = names;
  if (!first) return run();
  return withOneLock(first, () => withLockNames(rest, run));
}

async function withOneLock<T>(name: string, run: () => Promise<T>): Promise<T> {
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
export async function readDeskLedgerHold(form: DeskForm): Promise<DeskLedgerHold> {
  let payments: DevicePayment[];
  try {
    payments = await readDeskPaymentsOnDevice();
  } catch {
    return 'unknown';
  }
  const forForm = payments.filter(p => isPaymentForForm(p, form));
  if (forForm.length === 0) return null;
  const me = deviceAccount();
  return forForm.some(p => p.ownerId !== me) ? 'other-account' : 'own';
}
