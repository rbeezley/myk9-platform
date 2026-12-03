// The `premium_included` switch (MYK9-2598): constants and the device's
// remembered last answer. Display only: someone who edits the remembered value
// unlocks nothing, because the server decides every write.

import { STORAGE_KEYS } from '@/constants/storageKeys';

/** One query for the switch, shared by every consumer, signed in or out. */
export const PREMIUM_INCLUDED_QUERY_KEY = ['platform-settings', 'premium-included'] as const;

/** The app re-reads the switch at least this often while online. */
export const PREMIUM_INCLUDED_REFRESH_MS = 5 * 60 * 1000;

/**
 * How long a fresh read of the switch may authorize writes: one refresh
 * interval plus a minute's grace, so the scheduled re-read lands before trust
 * lapses. The remembered value is display only and never authorizes.
 */
export const PREMIUM_INCLUDED_TRUST_MS = PREMIUM_INCLUDED_REFRESH_MS + 60 * 1000;

/** Reason code stripe-checkout sends when it refuses a subscription while the switch is on. */
export const PREMIUM_INCLUDED_CHECKOUT_CODE = 'premium_included';

/** Shown when a checkout refusal sends the person to /fees. Matches the server's wording. */
export const PREMIUM_INCLUDED_MESSAGE =
  'Everything is included with your account. There is nothing to pay for.';

export interface RememberedPremiumIncluded {
  value: boolean;
  /** ISO time of the fresh read that produced `value`. */
  readAt: string;
}

export function readRememberedPremiumIncluded(): RememberedPremiumIncluded | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PREMIUM_INCLUDED);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { value, readAt } = parsed as { value?: unknown; readAt?: unknown };
    if (typeof value !== 'boolean' || typeof readAt !== 'string') return null;
    if (Number.isNaN(Date.parse(readAt))) return null;
    return { value, readAt };
  } catch {
    // Storage blocked or the value is corrupt: nothing is remembered.
    return null;
  }
}

export function rememberPremiumIncluded(value: boolean, readAt: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.PREMIUM_INCLUDED, JSON.stringify({ value, readAt }));
  } catch {
    // Storage full or blocked: the fresh read still applies for this session.
  }
}

/** True when an error is stripe-checkout's "everything is included" refusal. */
export function isPremiumIncludedRefusal(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { code?: unknown }).code === PREMIUM_INCLUDED_CHECKOUT_CODE
  );
}
