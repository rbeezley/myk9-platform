/**
 * MYK9-2479 (owner decision 2026-12-13, "Save on device, auto-send as same user"): a cash or
 * check payment the server could not be reached for is kept on THIS device, under the client
 * payment id the dialog already gave it (MYK9-1936), until the normal online
 * `record_enrollment_payment` call answers for that same id. The server records one id once,
 * so every resend is safe: a payment that did land is answered, not recorded again.
 *
 * Kept in localStorage: synchronous (the dialog can close the moment the write returns), shared
 * by every tab of this browser (the `storage` event), and left alone by sign-out, so money
 * typed under one account is still here when that account signs back in. Each payment names
 * the account that saved it (`ownerId`); only that account sends it or sees its details.
 *
 * One key per payment, never one shared list: every change is a single `setItem` or
 * `removeItem` on that payment's own keys, so two tabs changing different payments can never
 * overwrite each other (Codex round 1 on #5207). A payment's record is written once and never
 * rewritten; what the server later says about it (a refusal, a refused account) lives under
 * separate keys and is never written for a payment already settled.
 */
import type { LedgerMethod } from '@/features/payments/showPaymentLedger';

const RECORD_PREFIX = 'myk9.deskPayment.';
const REFUSAL_PREFIX = 'myk9.deskPaymentRefusal.';
const DENIED_PREFIX = 'myk9.deskPaymentDenied.';
const PREFIXES = [RECORD_PREFIX, REFUSAL_PREFIX, DENIED_PREFIX];

/** What the payment was, as the dialog first sent it. Written once. */
export interface DeskPaymentFields {
  /** The payment's own id: its key here and `p_client_payment_id` on every send. */
  clientPaymentId: string;
  /** The auth user id of the account that saved it: the only account that sends it. */
  ownerId: string;
  enrollmentId: string;
  showId: string | null;
  method: LedgerMethod;
  /** Dollars, as typed, in whole cents. Never null: a kept payment always names its amount. */
  amount: number;
  /** `YYYY-MM-DD` on the show's calendar. */
  receivedOn: string;
  reference: string | null;
  /**
   * True when a send began before it was kept (no answer, a server error); false when the
   * browser was offline. Only the toast at the save reads it: a kept payment's line says the
   * same either way, because any later send can also land without an answer.
   */
  attempted: boolean;
}

export interface DeskPaymentRecord extends DeskPaymentFields {
  /** ISO time it was kept on this device. */
  savedAt: string;
  /** The reason it was refused; a refused payment is never sent again. */
  refusal: string | null;
  /** The last send was refused for the signed-in account (42501); it is tried again. */
  accountRefused: boolean;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let cachedSignature: string | undefined;
let cachedList: readonly DeskPaymentRecord[] = [];

function isFields(value: unknown): value is DeskPaymentFields & { savedAt?: unknown } {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.clientPaymentId === 'string' &&
    typeof v.ownerId === 'string' &&
    typeof v.enrollmentId === 'string' &&
    (v.method === 'cash' || v.method === 'check') &&
    typeof v.amount === 'number' &&
    Number.isFinite(v.amount) &&
    v.amount > 0 &&
    typeof v.receivedOn === 'string'
  );
}

/** Every desk-payment key and its value, in key order: what the list is built from. */
function readEntries(): [string, string][] {
  const entries: [string, string][] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !PREFIXES.some(prefix => key.startsWith(prefix))) continue;
      const value = localStorage.getItem(key);
      if (value !== null) entries.push([key, value]);
    }
  } catch {
    return [];
  }
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function toRecord(key: string, raw: string, values: Map<string, string>): DeskPaymentRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isFields(parsed) || key !== RECORD_PREFIX + parsed.clientPaymentId) return null;
  const id = parsed.clientPaymentId;
  return {
    clientPaymentId: id,
    ownerId: parsed.ownerId,
    enrollmentId: parsed.enrollmentId,
    showId: typeof parsed.showId === 'string' ? parsed.showId : null,
    method: parsed.method,
    amount: parsed.amount,
    receivedOn: parsed.receivedOn,
    reference: typeof parsed.reference === 'string' ? parsed.reference : null,
    attempted: parsed.attempted === true,
    savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    refusal: values.get(REFUSAL_PREFIX + id) ?? null,
    accountRefused: values.has(DENIED_PREFIX + id),
  };
}

/** Every payment kept on this device, every account's, oldest first. Stable between changes. */
export function listDeskPayments(): readonly DeskPaymentRecord[] {
  const entries = readEntries();
  const signature = JSON.stringify(entries);
  if (signature === cachedSignature) return cachedList;
  cachedSignature = signature;
  const values = new Map(entries);
  const list: DeskPaymentRecord[] = [];
  for (const [key, raw] of entries) {
    if (!key.startsWith(RECORD_PREFIX)) continue;
    const record = toRecord(key, raw, values);
    if (record) list.push(record);
  }
  cachedList = list.sort((a, b) => (a.savedAt < b.savedAt ? -1 : a.savedAt > b.savedAt ? 1 : 0));
  return cachedList;
}

function notify() {
  for (const listener of [...listeners]) listener();
}

/**
 * Keeps a payment on this device. The same id twice keeps the first record unchanged, so a
 * retry of the same dialog never changes what will be sent. Throws if the device cannot store
 * it, so the caller never says "saved on this device" for money that is not.
 */
export function keepDeskPayment(fields: DeskPaymentFields): void {
  const key = RECORD_PREFIX + fields.clientPaymentId;
  if (localStorage.getItem(key) !== null) return;
  localStorage.setItem(key, JSON.stringify({ ...fields, savedAt: new Date().toISOString() }));
  if (localStorage.getItem(key) === null) {
    throw new Error('The payment could not be stored on this device.');
  }
  notify();
}

/**
 * Drops a payment and what was said about it: it was answered for, or its owner removed it.
 * Never throws: a storage error here must not turn a recorded payment into a failure. A record
 * the device would not drop is sent again later under its id and answered, not recorded twice.
 */
export function forgetDeskPayment(clientPaymentId: string): void {
  try {
    localStorage.removeItem(RECORD_PREFIX + clientPaymentId);
    localStorage.removeItem(REFUSAL_PREFIX + clientPaymentId);
    localStorage.removeItem(DENIED_PREFIX + clientPaymentId);
  } catch {
    // Left for the next send, which settles it.
  } finally {
    notify();
  }
}

/** Never throws: a note the device cannot store (storage full) is left out, never fatal. */
function setNote(prefix: string, clientPaymentId: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(prefix + clientPaymentId);
    // A note never outlives its payment: none is written for a payment already settled.
    else if (localStorage.getItem(RECORD_PREFIX + clientPaymentId) !== null) {
      localStorage.setItem(prefix + clientPaymentId, value);
    }
  } catch {
    // A refusal not stored is met again on the next send; a refused account the same.
  } finally {
    notify();
  }
}

/** Records the refusal of this id. It stays listed, unsent, until its owner removes it. */
export function markDeskPaymentRefused(clientPaymentId: string, reason: string): void {
  setNote(REFUSAL_PREFIX, clientPaymentId, reason);
}

/** Notes (or clears) that the last send was refused for the signed-in account (42501). */
export function markDeskPaymentAccountRefused(clientPaymentId: string, refused: boolean): void {
  setNote(DENIED_PREFIX, clientPaymentId, refused ? new Date().toISOString() : null);
}

/** Subscribes to changes from this tab and from other tabs of this browser. */
export function subscribeDeskPayments(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    const key = event.key;
    if (key === null || PREFIXES.some(prefix => key.startsWith(prefix))) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Payments still to send for this form, any account's: what holds a form-wide change. */
export function countUnsentForForm(enrollmentId: string): number {
  return listDeskPayments().filter(r => r.enrollmentId === enrollmentId && r.refusal === null)
    .length;
}

/** Every payment on this device not yet recorded (refused ones too): for the sign-out warning. */
export function countKeptDeskPayments(): number {
  return listDeskPayments().length;
}
