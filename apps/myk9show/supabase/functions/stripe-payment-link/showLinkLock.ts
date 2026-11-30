// MYK9-2451: one payment link per show at a time.
//
// Re-request safety reads the open links for these entries, expires them in
// Stripe, then creates the new session and stores its row. Two requests that
// run that sequence at once both read "no open link" and each make one, so the
// payer can pay twice. The per-show money lock (the one refunds and payouts
// hold) serialises the sequence: a second request is refused with 409 and
// retries. The lock is per show, not per entry, so two secretaries working
// different entries in one show can bump into each other; the cost is one retry.
//
// Deno-free (structural lock client) so it runs under vitest.

import { acquireShowMoneyLock, type ShowMoneyLockClient } from '../_shared/showMoneyLock.ts';

// The holder may be another link request, a refund or the payout run, so the
// sentence names none of them.
export const PAYMENT_LINK_IN_PROGRESS_MESSAGE =
  'Another payment task for this show is running. Try again in a moment.';
export const PAYMENT_LINK_LOCK_FAILED_MESSAGE =
  'Could not start the payment link. Please try again.';
/**
 * Longer than an edge function can run (400 s wall clock), so the lock never
 * expires under a live holder and lets a second request in mid-flight. A crashed
 * holder frees the show after this.
 */
export const PAYMENT_LINK_LOCK_TTL_MS = 7 * 60 * 1000;

export interface ShowLinkLockRefusal {
  status: 409 | 500;
  error: string;
}

export type ShowLinkLockResult<T> =
  { ok: true; value: T } | { ok: false; refusal: ShowLinkLockRefusal };

/** Runs `work` while holding the show's money lock; refuses when another holder has it. */
export async function withShowLinkLock<T>(
  client: ShowMoneyLockClient,
  showId: string,
  work: () => Promise<T>
): Promise<ShowLinkLockResult<T>> {
  const lock = await acquireShowMoneyLock(client, showId, {
    holder: 'stripe-payment-link',
    ttlMs: PAYMENT_LINK_LOCK_TTL_MS,
  });
  if (!lock.ok) {
    if (lock.reason === 'locked') {
      return { ok: false, refusal: { status: 409, error: PAYMENT_LINK_IN_PROGRESS_MESSAGE } };
    }
    console.error(`Could not take the money lock for show ${showId}:`, lock.message);
    return { ok: false, refusal: { status: 500, error: PAYMENT_LINK_LOCK_FAILED_MESSAGE } };
  }

  try {
    return { ok: true, value: await work() };
  } finally {
    try {
      await lock.release();
    } catch (err) {
      // The link outcome stands; the lock frees itself when its TTL passes.
      console.error(`Could not release the money lock for show ${showId}:`, err);
    }
  }
}
