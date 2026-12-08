// Create a club's payout account (MYK9-1955) with the setup questions
// pre-filled (MYK9-1954). Deno-free (the Stripe call is injected) so vitest
// runs it.

import {
  buildClubAccountRequest,
  type ClubAccountCreateParams,
  type ClubAccountFacts,
} from './clubAccountParams.ts';

export interface CreateClubAccountDeps {
  /** stripe.accounts.create; resolves to the new account's id, throws Stripe's error. */
  createAccount: (params: ClubAccountCreateParams) => Promise<string>;
}

/** Stripe refused the website: `url_invalid` on business_profile[url] (seen in test mode 2026-12-08). */
function isWebsiteRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, param } = error as { code?: unknown; param?: unknown };
  return code === 'url_invalid' || param === 'business_profile[url]';
}

/**
 * Create the club's account and return its id. A club website Stripe refuses is
 * dropped and the create retried once without it: the treasurer can still enter
 * it on Stripe's pages, and a typo on the club's page must not block the bank
 * connection.
 */
export async function createClubAccount(
  deps: CreateClubAccountDeps,
  facts: ClubAccountFacts
): Promise<string> {
  const params = buildClubAccountRequest(facts);
  try {
    return await deps.createAccount(params);
  } catch (error) {
    if (!params.business_profile.url || !isWebsiteRefusal(error)) throw error;
    return await deps.createAccount(buildClubAccountRequest(facts, { omitWebsite: true }));
  }
}
