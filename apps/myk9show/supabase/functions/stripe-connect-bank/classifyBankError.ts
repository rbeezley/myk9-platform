// Classify a stripe-connect-bank failure into a SAFE client code (MYK9-1984). The raw
// Stripe text embeds account ids, so it is logged, never returned. Deno-free; duck-types
// the Stripe SDK error fields (`type`, `statusCode`, `code`) instead of importing the class.

export type BankErrorCode = 'stripe_account_unavailable' | 'stripe_unavailable' | 'bank_failed';

const UNREACHABLE_TYPES = new Set(['StripeRateLimitError', 'StripeConnectionError']);

export function classifyBankError(error: unknown): BankErrorCode {
  const { type, statusCode, code } = (error ?? {}) as {
    type?: unknown;
    statusCode?: unknown;
    code?: unknown;
  };
  if (typeof type === 'string' && UNREACHABLE_TYPES.has(type)) return 'stripe_unavailable';
  if (type === 'StripeAPIError' && typeof statusCode === 'number' && statusCode >= 500) {
    return 'stripe_unavailable';
  }
  // The account is gone, disconnected from the platform, or not yet able to sign in
  // (a login link needs a finished set-up).
  if (code === 'resource_missing' || type === 'StripePermissionError') {
    return 'stripe_account_unavailable';
  }
  if (type === 'StripeInvalidRequestError') return 'stripe_account_unavailable';
  return 'bank_failed';
}
