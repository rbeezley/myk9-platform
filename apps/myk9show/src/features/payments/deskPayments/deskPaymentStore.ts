/**
 * MYK9-2479 (owner decision 2026-12-13, "Save on device, auto-send as same user"): a cash or
 * check payment the server could not be reached for is kept on THIS device, under the client
 * payment id the dialog already gave it (MYK9-1936), until the normal online
 * `record_enrollment_payment` call answers for that same id. The server records one id once,
 * so every resend is safe: a payment that did land is answered, not recorded again.
 *
 * Kept in localStorage: synchronous (the dialog can close the moment the write returns), shared
 * by every tab of this browser (the `storage` event), and left alone by sign-out, so money
 * typed under one account is still here when that account signs back in. Every account's
 * payments live in one list; each record names the account that saved it, and only that
 * account sends it or sees its details (`ownerId`).
 *
 * A record is never edited after it is saved, apart from the refusal the server gave it: its
 * id, amount, method, date and check number are what the first send carried, so no resend can
 * ever differ from it.
 */
import type { LedgerMethod } from '@/features/payments/showPaymentLedger';

const STORAGE_KEY = 'myk9.deskPayments.v1';

export interface DeskPaymentRecord {
  /** The payment's own id: the key here and `p_client_payment_id` on every send. */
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
  /** ISO time it was kept on this device. */
  savedAt: string;
  /** The server's reason when it refused this id; a refused payment is never sent again. */
  refusal: string | null;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let cachedRaw: string | null | undefined;
let cachedList: readonly DeskPaymentRecord[] = [];

function isRecord(value: unknown): value is DeskPaymentRecord {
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

function readRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Every payment kept on this device, every account's. A stable array between changes. */
export function listDeskPayments(): readonly DeskPaymentRecord[] {
  const raw = readRaw();
  if (raw === cachedRaw) return cachedList;
  cachedRaw = raw;
  let parsed: unknown = [];
  try {
    parsed = raw ? JSON.parse(raw) : [];
  } catch {
    parsed = [];
  }
  cachedList = Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  return cachedList;
}

function notify() {
  for (const listener of [...listeners]) listener();
}

/** Throws when the device refuses the write (storage full or blocked): nothing was kept. */
function writeAll(list: readonly DeskPaymentRecord[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  notify();
}

/**
 * Keeps a payment on this device. The same id twice keeps the first record unchanged, so a
 * retry of the same dialog never changes what will be sent. Throws if the device cannot store
 * it, so the caller never says "saved on this device" for money that is not.
 */
export function keepDeskPayment(record: Omit<DeskPaymentRecord, 'savedAt' | 'refusal'>): void {
  const list = listDeskPayments();
  if (list.some(r => r.clientPaymentId === record.clientPaymentId)) return;
  writeAll([...list, { ...record, savedAt: new Date().toISOString(), refusal: null }]);
  if (!listDeskPayments().some(r => r.clientPaymentId === record.clientPaymentId)) {
    throw new Error('The payment could not be stored on this device.');
  }
}

/** Drops a payment: the server answered for its id, or its owner removed a refused one. */
export function forgetDeskPayment(clientPaymentId: string): void {
  const list = listDeskPayments();
  if (!list.some(r => r.clientPaymentId === clientPaymentId)) return;
  writeAll(list.filter(r => r.clientPaymentId !== clientPaymentId));
}

/** Records the server's refusal of this id. It stays listed, unsent, until its owner removes it. */
export function markDeskPaymentRefused(clientPaymentId: string, reason: string): void {
  const list = listDeskPayments();
  if (!list.some(r => r.clientPaymentId === clientPaymentId)) return;
  writeAll(list.map(r => (r.clientPaymentId === clientPaymentId ? { ...r, refusal: reason } : r)));
}

/** Subscribes to changes from this tab and from other tabs of this browser. */
export function subscribeDeskPayments(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) listener();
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
