// What the club admin may read about the club's payout bank (MYK9-1984). Deno-free so it
// runs under vitest; it duck-types the Stripe account instead of importing the SDK.
//
// Only the bank's name and the last four digits leave this module. The routing number,
// the fingerprint and every other field Stripe returns are dropped here, so no caller can
// pass them on by accident. Nothing is stored: the function reads Stripe on each request.

export interface PayoutDestination {
  /** 'bank' for a bank account, 'card' for a debit card Stripe pays out to. */
  kind: 'bank' | 'card';
  /** The bank's name, or the card brand. Null when Stripe does not say. */
  name: string | null;
  last4: string;
}

export interface BankSummary {
  destination: PayoutDestination | null;
  /** The email on the Stripe account: where Stripe sends a sign-in code if the phone fails. */
  signInEmail: string | null;
}

interface ExternalAccountLike {
  object?: unknown;
  bank_name?: unknown;
  brand?: unknown;
  last4?: unknown;
  default_for_currency?: unknown;
}

interface AccountLike {
  email?: unknown;
  external_accounts?: { data?: unknown } | null;
}

const LAST4 = /^\d{4}$/;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function toDestination(external: ExternalAccountLike): PayoutDestination | null {
  const last4 = text(external.last4);
  if (!last4 || !LAST4.test(last4)) return null;
  if (external.object === 'bank_account') {
    return { kind: 'bank', name: text(external.bank_name), last4 };
  }
  if (external.object === 'card') return { kind: 'card', name: text(external.brand), last4 };
  return null;
}

/**
 * The account Stripe pays the club's money into: the default for its currency when Stripe
 * marks one, otherwise the first it lists. A club normally has exactly one.
 */
export function summarizeClubBank(account: AccountLike): BankSummary {
  const raw = account.external_accounts?.data;
  const externals = (Array.isArray(raw) ? raw : []).filter(
    (entry): entry is ExternalAccountLike => typeof entry === 'object' && entry !== null
  );
  const chosen = externals.find(entry => entry.default_for_currency === true) ?? externals[0];
  return {
    destination: chosen ? toDestination(chosen) : null,
    signInEmail: text(account.email),
  };
}
