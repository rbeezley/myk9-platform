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
  listDeskPayments,
  markDeskPaymentAccountRefused,
  markDeskPaymentRefused,
  type DeskPaymentRecord,
} from './deskPaymentStore';
import { readBoundSession, type BoundSession } from './liveSessionUser';

/** How long one send waits for an answer before the payment counts as unsent (plan § 2). */
export const DESK_SEND_TIMEOUT_MS = 10_000;

export type DeskSendOutcome =
  'recorded' | 'refused' | 'denied' | 'unreachable' | 'not-owner' | 'busy';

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
  /** The form as it was left after the write; null when the answer carried no form. */
  recorded: RecordedEnrollmentPayment | null;
}

type RecordedListener = (event: DeskPaymentRecordedEvent) => void;
const recordedListeners = new Set<RecordedListener>();
const CHANNEL_NAME = 'myk9-desk-payments';
let channel: BroadcastChannel | null | undefined;

function emitLocal(event: DeskPaymentRecordedEvent) {
  for (const listener of [...recordedListeners]) {
    try {
      listener(event);
    } catch {
      // One page failing to refresh never turns a recorded payment into a failure.
    }
  }
}

/** The cross-tab channel, opened once; null where the browser has none. */
function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null;
  if (channel) {
    channel.onmessage = (message: MessageEvent<DeskPaymentRecordedEvent>) => {
      if (message.data && typeof message.data.enrollmentId === 'string') emitLocal(message.data);
    };
  }
  return channel;
}

/**
 * Called after a kept payment is recorded, in this tab or another tab of this browser, so an
 * open Entry Management shows the form's new balance (Codex round 1 on #5207).
 */
export function onDeskPaymentRecorded(listener: RecordedListener): () => void {
  getChannel();
  recordedListeners.add(listener);
  return () => {
    recordedListeners.delete(listener);
  };
}

function emitRecorded(event: DeskPaymentRecordedEvent) {
  emitLocal(event);
  try {
    getChannel()?.postMessage(event);
  } catch {
    // Another tab then reloads the form when it next loads its entries.
  }
}

const inFlight = new Set<string>();

const FRIENDLY_PREFIX = 'Payment not recorded: ';

/** The reason written for a person, when there is one; never a raw technical message. */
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

export interface DeskSendOptions {
  write?: Write;
  timeoutMs?: number;
  /** The session the request is sent as, read at the moment of sending, with its own client. */
  session?: () => Promise<BoundSession | null>;
}

/** Sends one kept payment once, only as the account that saved it. Never throws. */
export async function sendDeskPayment(
  record: DeskPaymentRecord,
  options: DeskSendOptions = {}
): Promise<DeskSendOutcome> {
  const {
    write = recordEnrollmentPayment,
    timeoutMs = DESK_SEND_TIMEOUT_MS,
    session = readBoundSession,
  } = options;
  if (record.refusal !== null) return 'refused';
  if (inFlight.has(record.clientPaymentId)) return 'busy';
  inFlight.add(record.clientPaymentId);
  try {
    // The common send boundary: the automatic and the Send now paths both pass here. The
    // write goes through a client bound to the session just checked, so it is sent as the
    // account that saved the payment, whatever another tab does meanwhile.
    const sendingAs = await withDeskSendTimeout(session(), timeoutMs);
    if (!sendingAs || sendingAs.userId !== record.ownerId) return 'not-owner';
    const recorded = await withDeskSendTimeout(
      write(
        record.enrollmentId,
        {
          kind: 'payment',
          method: record.method,
          amount: record.amount,
          receivedOn: record.receivedOn,
          reference: record.reference,
          clientPaymentId: record.clientPaymentId,
        },
        sendingAs.client
      ),
      timeoutMs
    );
    forgetDeskPayment(record.clientPaymentId);
    emitRecorded({ enrollmentId: record.enrollmentId, showId: record.showId, recorded });
    return 'recorded';
  } catch (err) {
    if (isChangedRetryRefusal(err)) {
      // A kept payment never changes, so its id already held means it is on the form.
      forgetDeskPayment(record.clientPaymentId);
      emitRecorded({ enrollmentId: record.enrollmentId, showId: record.showId, recorded: null });
      return 'recorded';
    }
    if (isNotAuthorized(err)) {
      // Not final: a session that lapsed into the anonymous role raises it too.
      markDeskPaymentAccountRefused(record.clientPaymentId, true);
      return 'denied';
    }
    const failure = ledgerFailure(err);
    if (failure.outcome === 'failed') {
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
 * payments are never sent here, and each send checks the live account again.
 */
export async function sendOwnDeskPayments(
  signedInUserId: () => string | null,
  list: readonly DeskPaymentRecord[],
  options?: DeskSendOptions
): Promise<void> {
  // Every payment gets its own try on every run, whatever happened to the one before it, so
  // no payment that keeps failing can hold up another (Codex rounds 1 and 2 on #5207).
  for (const { clientPaymentId } of list) {
    // Read again just before each send: an earlier send can take seconds, and meanwhile Send
    // now or another tab may have settled, refused or removed this one.
    const record = listDeskPayments().find(r => r.clientPaymentId === clientPaymentId);
    if (!record || record.ownerId !== signedInUserId() || record.refusal !== null) continue;
    await sendDeskPayment(record, options);
  }
}
