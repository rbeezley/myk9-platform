/**
 * MYK9-2479: the one way a typed cash or check payment is recorded. It is written on this device
 * first, then the queue is asked to send it now, and the dialog waits up to 10 seconds for that
 * one entry's outcome. Nothing here sends the payment itself: the queue does, as the account that
 * saved it.
 */
import { onlineManager } from '@tanstack/react-query';
import { QueueOwnerChangedError } from '@myk9/replication';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { ledgerHasClientPayment } from '@/services/database/show-payments';
import { logger } from '@/services/LoggingService';
import {
  DESK_PAYMENT_TABLE,
  announceDeskPaymentsChanged,
  queueDeskPayment,
  readDeskPaymentEntry,
  type DevicePayment,
  type TypedDeskPayment,
} from './deskPaymentDevice';

export const DESK_PAYMENT_WAIT_MS = 10_000;
const POLL_MS = 250;

export type DeskPaymentOutcome =
  /** The server recorded it. */
  | { kind: 'saved' }
  /** Saved on this device and not confirmed yet: it sends on its own, or waits for Try again. */
  | { kind: 'kept' }
  /** The server refused it and the ledger has no such payment: nothing was recorded. Removed. */
  | { kind: 'refused'; error: Error & { code?: string } }
  /** The saved sign-in is not the account that pressed Save: nothing was written. */
  | { kind: 'account-changed' }
  /** The device could not save it: nothing was written. */
  | { kind: 'not-saved' };

/** What a refused saved payment really is, after asking the ledger. */
export type RefusalCheck = 'recorded' | 'not-recorded' | 'unknown';

/**
 * A refusal with 22023 and no ledger row is proven "not recorded". A 22023 whose ledger row exists
 * was recorded earlier: the saved copy is settled (removed) here. 42501, an exhausted retry and an
 * unanswered lookup stay unknown, because the same missing permission can hide the ledger row.
 */
export async function checkRefusedPayment(payment: DevicePayment): Promise<RefusalCheck> {
  if (payment.state !== 'refused') return 'unknown';
  let recorded: boolean;
  try {
    recorded = await ledgerHasClientPayment(payment.clientPaymentId);
  } catch (err) {
    logger.warn('Could not check a refused desk payment', 'secretary', {}, err as Error);
    return 'unknown';
  }
  if (!recorded) return 'not-recorded';
  await removeSavedPayment(payment.mutationId);
  return 'recorded';
}

/** Removes a stopped payment from this device (after a ledger check, never on its own). */
export async function removeSavedPayment(mutationId: string): Promise<void> {
  await mutationManager.discardFailedMutation(mutationId);
  announceDeskPaymentsChanged();
}

const isOffline = () =>
  !onlineManager.isOnline() || (typeof navigator !== 'undefined' && navigator.onLine === false);

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function recordDeskPayment(input: {
  ownerId: string;
  enrollmentId: string;
  showId: string | undefined;
  payment: TypedDeskPayment;
  waitMs?: number;
}): Promise<DeskPaymentOutcome> {
  let mutationId: string;
  try {
    mutationId = await queueDeskPayment(input);
  } catch (err) {
    if (err instanceof QueueOwnerChangedError) return { kind: 'account-changed' };
    logger.error('Could not save a desk payment on this device', 'secretary', {}, err as Error);
    return { kind: 'not-saved' };
  }
  if (isOffline()) return { kind: 'kept' };

  void mutationManager
    .sendRowNow(DESK_PAYMENT_TABLE, input.payment.clientPaymentId)
    .catch((err: unknown) =>
      logger.warn('Desk payment send pass failed', 'secretary', {}, err as Error)
    );

  const deadline = Date.now() + (input.waitMs ?? DESK_PAYMENT_WAIT_MS);
  for (;;) {
    let entry: Awaited<ReturnType<typeof readDeskPaymentEntry>>;
    try {
      entry = await readDeskPaymentEntry(mutationId);
    } catch {
      return { kind: 'kept' };
    }
    if (entry.state === 'gone') {
      announceDeskPaymentsChanged();
      return { kind: 'saved' };
    }
    if (entry.state === 'failed') return settleFailedInDialog(entry.payment);
    if (Date.now() >= deadline) return { kind: 'kept' };
    await pause(POLL_MS);
  }
}

async function settleFailedInDialog(payment: DevicePayment): Promise<DeskPaymentOutcome> {
  const check = await checkRefusedPayment(payment);
  if (check === 'recorded') return { kind: 'saved' };
  if (check === 'unknown') {
    announceDeskPaymentsChanged();
    return { kind: 'kept' };
  }
  try {
    await removeSavedPayment(payment.mutationId);
  } catch (err) {
    logger.warn('Could not remove a refused desk payment', 'secretary', {}, err as Error);
    return { kind: 'kept' };
  }
  const error = Object.assign(new Error(refusalText(payment.error)), { code: '22023' });
  return { kind: 'refused', error };
}

/** The server's own sentence, without the prefix the queue adds when it stops a write. */
export function refusalText(stored: string | undefined): string {
  return (stored ?? '').replace(/^(?:non-retryable error|max retries exceeded):\s*/i, '').trim();
}
