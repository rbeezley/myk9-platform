// Create a club's payout account through Stripe's Accounts v2 API (MYK9-1955).
// The pinned npm:stripe SDK predates /v2/core/accounts, so this one call is a
// plain fetch. Every other call (account links, retrieve, delete, transfers)
// stays on the v1 SDK, which accepts a v2 account's id:
// https://docs.stripe.com/connect/accounts-v2/migrate-integration
//
// Deno-free (fetch is injected) so vitest runs it.

import { buildClubAccountRequest, type ClubAccountFacts } from './clubAccountParams.ts';

/** A GA (non-preview) API version that has Accounts v2. */
export const STRIPE_V2_API_VERSION = '2026-11-18.endive';
const V2_ACCOUNTS_URL = 'https://api.stripe.com/v2/core/accounts';

/**
 * Shaped like the v1 SDK's errors (`type`, `statusCode`, `code`) so the
 * existing classifyOnboardError maps it to the same safe client codes. The
 * message holds the HTTP status only: Stripe's code is on `code` (logged by
 * the caller), because classifyOnboardError reads the message, and a code such
 * as `capability_not_available_in_country` must not read as "still verifying".
 */
export class StripeV2Error extends Error {
  readonly type: string;
  readonly statusCode: number;
  readonly code: string | undefined;

  constructor(statusCode: number, code: string | undefined) {
    super(`Stripe v2 account create failed: HTTP ${statusCode}`);
    this.name = 'StripeV2Error';
    this.statusCode = statusCode;
    this.code = code;
    this.type =
      statusCode === 429
        ? 'StripeRateLimitError'
        : statusCode >= 500
          ? 'StripeAPIError'
          : 'StripeInvalidRequestError';
  }
}

export interface CreateClubAccountDeps {
  secretKey: string;
  fetch: typeof fetch;
}

async function postAccount(
  deps: CreateClubAccountDeps,
  body: Record<string, unknown>,
  idempotencyKey: string
): Promise<string> {
  let response: Response;
  try {
    response = await deps.fetch(V2_ACCOUNTS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deps.secretKey}`,
        'Stripe-Version': STRIPE_V2_API_VERSION,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    // Network failure: same class the v1 SDK throws, so the client says "try again".
    const wrapped = new Error(error instanceof Error ? error.message : 'network error');
    (wrapped as Error & { type: string }).type = 'StripeConnectionError';
    throw wrapped;
  }
  let payload: { id?: unknown; error?: { code?: unknown } } = {};
  try {
    payload = await response.json();
  } catch {
    // An unreadable body is judged by its status below.
  }
  if (!response.ok) {
    const code = typeof payload.error?.code === 'string' ? payload.error.code : undefined;
    throw new StripeV2Error(response.status, code);
  }
  if (typeof payload.id !== 'string' || !payload.id.startsWith('acct_')) {
    throw new StripeV2Error(502, 'missing_account_id');
  }
  return payload.id;
}

/**
 * Create the club's account and return its id. A club website Stripe refuses
 * (`url_invalid`) is dropped and the create retried once without it: the
 * treasurer can still enter it on Stripe's pages, and a typo on the club's page
 * must not block the bank connection.
 */
export async function createClubAccount(
  deps: CreateClubAccountDeps,
  facts: ClubAccountFacts,
  idempotencyKey: string
): Promise<string> {
  try {
    return await postAccount(deps, buildClubAccountRequest(facts), idempotencyKey);
  } catch (error) {
    if (!(error instanceof StripeV2Error) || error.code !== 'url_invalid') throw error;
    return await postAccount(
      deps,
      buildClubAccountRequest(facts, { omitWebsite: true }),
      `${idempotencyKey}:no-website`
    );
  }
}
