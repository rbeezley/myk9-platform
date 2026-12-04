// The `premium_included` switch (MYK9-2598): constants, the device's
// remembered last answer, and the one client rule. Someone who edits the
// remembered value unlocks nothing, because the server decides every save.

import { STORAGE_KEYS } from '@/constants/storageKeys';

/** One query for the switch, shared by every consumer, signed in or out. */
export const PREMIUM_INCLUDED_QUERY_KEY = ['platform-settings', 'premium-included'] as const;

/** The app re-reads the switch at least this often while online. */
export const PREMIUM_INCLUDED_REFRESH_MS = 5 * 60 * 1000;

/**
 * The one client rule (MYK9-2598): is the switch KNOWN to be off? True only when
 * a successful read (this session's, or the one the device remembers) said off.
 * Unknown (no read yet, or every read failed) is not off.
 */
export function isPremiumIncludedKnownOff(premiumIncluded: boolean | null | undefined): boolean {
  return premiumIncluded === false;
}

/**
 * Paid surfaces (Pricing plans, upgrade links, the Analytics trial banner,
 * Plan & billing, /subscription) show only in known paid mode, or for an
 * account with a confirmed paid subscription (it keeps its billing controls).
 */
export function showsPaidSurfaces(input: {
  premiumIncluded: boolean | null | undefined;
  hasPaidSubscription: boolean;
}): boolean {
  return isPremiumIncludedKnownOff(input.premiumIncluded) || input.hasPaidSubscription;
}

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
