// The Accounts v2 request that creates a club's payout account (MYK9-1955) with
// what the app already knows filled in (MYK9-1954). Deno-free so vitest runs it.
//
// Account setup (owner decision on MYK9-1955, 2026-11-20): the club only receives
// transfers (separate charges and transfers, so the platform is the business of
// record), it signs in through the Express Dashboard, and the platform is
// responsible for negative balances and fees. Stripe allows a recipient-only
// account only with `dashboard` express or none AND both responsibilities on the
// application: https://docs.stripe.com/connect/marketplace/tasks/create.
// `losses_collector: 'stripe'` is never used here (owner: "Never losses = stripe").
//
// Everything pre-filled is a starting value: Stripe's onboarding asks the
// treasurer to confirm it before they accept Stripe's terms, and they can
// change it there. The treasurer, not the app, attests to what is submitted.

export const CLUB_PRODUCT_DESCRIPTION =
  'Dog club that holds scent work trials. Entry fees are collected through myK9Show.';

export interface ClubAccountFacts {
  clubId: string;
  /** The club's name in myK9Show, sent as a starting value for its legal name. */
  clubName: string | null;
  /** The club's website on file, if any. */
  clubWebsite: string | null;
  /** The signed-in treasurer's email. Stripe requires a contact email for a recipient account. */
  contactEmail: string;
  /** The treasurer's answer to "Does the club have its own tax ID (EIN)?"; undefined if not asked. */
  hasEin: boolean | undefined;
}

export interface ClubAccountOptions {
  /** Leave out the website, for a retry after Stripe refused it as invalid. */
  omitWebsite?: boolean;
}

/**
 * A website Stripe will accept as `business_url`, or null. Adds https:// to a
 * bare domain ("heartlandscent.org") and drops anything that is not a public
 * http(s) address with a dotted host, so a typo on the club's page cannot stop
 * its treasurer from connecting a bank account.
 */
export function normalizeClubWebsite(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!url.hostname.includes('.') || url.username || url.password) return null;
  return url.toString();
}

function cleanName(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

/** The body for POST /v2/core/accounts. */
export function buildClubAccountRequest(
  facts: ClubAccountFacts,
  options: ClubAccountOptions = {}
): Record<string, unknown> {
  const name = cleanName(facts.clubName);
  const website = options.omitWebsite ? null : normalizeClubWebsite(facts.clubWebsite);

  const identity: Record<string, unknown> = { country: 'us' };
  if (facts.hasEin === true) {
    identity.entity_type = 'non_profit';
    if (name) identity.business_details = { registered_name: name };
  } else if (facts.hasEin === false) {
    // No EIN: Stripe sets the account up in the treasurer's own name, with
    // their Social Security number. The club's name is still its public name.
    identity.entity_type = 'individual';
  }

  const profile: Record<string, unknown> = { product_description: CLUB_PRODUCT_DESCRIPTION };
  if (name) profile.doing_business_as = name;
  if (website) profile.business_url = website;

  const body: Record<string, unknown> = {
    contact_email: facts.contactEmail,
    dashboard: 'express',
    identity,
    configuration: {
      recipient: {
        capabilities: { stripe_balance: { stripe_transfers: { requested: true } } },
      },
    },
    defaults: {
      currency: 'usd',
      locales: ['en-US'],
      responsibilities: { fees_collector: 'application', losses_collector: 'application' },
      profile,
    },
    metadata: { club_id: facts.clubId },
  };
  if (name) body.display_name = name;
  return body;
}
