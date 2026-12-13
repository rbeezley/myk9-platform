/**
 * MYK9-2479: sends a payment kept on this device through the one write every desk payment
 * uses, `record_enrollment_payment`, under the payment's own id. There is no second path and
 * no background queue: a resend is the same online call the dialog made, and the server
 * answers a repeated id with the form as it left it instead of recording it again.
 *
 * How a send ends:
 * - `recorded`: the server answered for this id. The record is dropped.
 * - `refused`: the server refused it before writing anything (22023). The record stays,
 *   with the reason, and is never sent again; its owner may remove it.
 * - `unreachable`: no answer (offline, captive Wi-Fi, a timeout, a server error, or a 42501
 *   that a lapsed session can also cause). The record
 *   stays and the next send carries the same id.
 * - `busy`: this id is already being sent from this tab.
 */
import type { RecordedEnrollmentPayment } from '@/features/payments/showPaymentLedger';
import {
  isChangedRetryRefusal,
  ledgerFailure,
  NOT_AUTHORIZED_CODE,
} from '@/features/payments/ledgerFailure';
import { recordEnrollmentPayment } from '@/services/database/show-payments';
import {
  forgetDeskPayment,
  markDeskPaymentRefused,
  type DeskPaymentRecord,
} from './deskPaymentStore';

/** How long one send waits for an answer before the payment counts as unsent (plan § 2). */
export const DESK_SEND_TIMEOUT_MS = 10_000;

export type DeskSendOutcome = 'recorded' | 'refused' | 'unreachable' | 'busy';

/** A send that got no answer in time. It has no Postgres code, so it reads as unconfirmed. */
export class DeskSendTimeoutError extends Error {
  constructor() {
    super('No answer from myK9Show in time.');
    this.name = 'DeskSendTimeoutError';
  }
}

/** Rejects with DeskSendTimeoutError if `work` has not settled within `ms`. */
export function withDeskSendTimeout<T>(work: Promise<T>, ms = DESK_SEND_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeskSendTimeoutError()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export interface DeskPaymentRecordedEvent {
  enrollmentId: string;
  showId: string | null;
  /** The form as the server left it; null when the server's answer carried no form. */
  recorded: RecordedEnrollmentPayment | null;
}

type RecordedListener = (event: DeskPaymentRecordedEvent) => void;
const recordedListeners = new Set<RecordedListener>();

/** Called after a kept payment is recorded, so an open Entry Management can show it. */
export function onDeskPaymentRecorded(listener: RecordedListener): () => void {
  recordedListeners.add(listener);
  return () => {
    recordedListeners.delete(listener);
  };
}

function emitRecorded(event: DeskPaymentRecordedEvent) {
  for (const listener of [...recordedListeners]) listener(event);
}

const inFlight = new Set<string>();

const FRIENDLY_PREFIX = 'Payment not recorded: ';

/** The server's own reason when it wrote one for a person; never a raw technical message. */
function refusalReason(message: string): string {
  return message.startsWith(FRIENDLY_PREFIX)
    ? `myK9Show said: ${message.slice(FRIENDLY_PREFIX.length)}.`
    : 'myK9Show could not accept it.';
}

function isNotAuthorized(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === NOT_AUTHORIZED_CODE
  );
}

type Write = typeof recordEnrollmentPayment;

/** Sends one kept payment once. Never throws. */
export async function sendDeskPayment(
  record: DeskPaymentRecord,
  options: { write?: Write; timeoutMs?: number } = {}
): Promise<DeskSendOutcome> {
  const { write = recordEnrollmentPayment, timeoutMs = DESK_SEND_TIMEOUT_MS } = options;
  if (record.refusal !== null) return 'refused';
  if (inFlight.has(record.clientPaymentId)) return 'busy';
  inFlight.add(record.clientPaymentId);
  try {
    const recorded = await withDeskSendTimeout(
      write(record.enrollmentId, {
        kind: 'payment',
        method: record.method,
        amount: record.amount,
        receivedOn: record.receivedOn,
        reference: record.reference,
        clientPaymentId: record.clientPaymentId,
      }),
      timeoutMs
    );
    forgetDeskPayment(record.clientPaymentId);
    emitRecorded({ enrollmentId: record.enrollmentId, showId: record.showId, recorded });
    return 'recorded';
  } catch (err) {
    if (isChangedRetryRefusal(err)) {
      // A kept payment never changes, so the server holding its id means it is on the form.
      forgetDeskPayment(record.clientPaymentId);
      emitRecorded({ enrollmentId: record.enrollmentId, showId: record.showId, recorded: null });
      return 'recorded';
    }
    const failure = ledgerFailure(err);
    // Only the RPC's own refusal (22023) is final. A 42501 can also come from a session that
    // lapsed into the anonymous role, which says nothing about the payment, so it stays to send.
    if (failure.outcome === 'failed' && !isNotAuthorized(err)) {
      markDeskPaymentRefused(record.clientPaymentId, refusalReason(failure.message));
      return 'refused';
    }
    return 'unreachable';
  } finally {
    inFlight.delete(record.clientPaymentId);
  }
}

/**
 * Sends every payment this account kept on this device, one at a time. Another account's
 * payments are never sent here: each send is the signed-in session's own write.
 */
export async function sendOwnDeskPayments(
  signedInUserId: () => string | null,
  list: readonly DeskPaymentRecord[],
  options?: Parameters<typeof sendDeskPayment>[1]
): Promise<void> {
  for (const record of list) {
    // Read before each send: an account switched mid-run never sends the earlier one's money.
    if (record.ownerId !== signedInUserId() || record.refusal !== null) continue;
    const outcome = await sendDeskPayment(record, options);
    // No connection: the rest would wait the same way. The next trigger tries again.
    if (outcome === 'unreachable') return;
  }
}
