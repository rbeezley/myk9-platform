// The request that creates a club's payout account (MYK9-1955) with what the
// app already knows filled in (MYK9-1954). Deno-free so vitest runs it.
//
// Account setup (owner decision on MYK9-1955, 2026-11-20, option B after the
// option C trial failed on 2026-12-08: Accounts v2 is not enabled for the
// platform, and a transfers-only account needs Stripe's approval): v1 controller
// properties identical to Express, replacing the legacy `type: 'express'`.
// Express Dashboard, platform pays fees, platform responsible for negative
// balances (https://docs.stripe.com/connect/migrate-to-controller-properties).
// `losses.payments: 'stripe'` is never used here (owner: "Never losses = stripe").
// Both capabilities are requested because Stripe refuses transfers without
// card_payments unless it has approved the platform for that.
//
// Everything pre-filled is a starting value: Stripe's onboarding shows it to the
// treasurer, who can change it before accepting Stripe's terms. The treasurer,
// not the app, attests to what is submitted.

export const CLUB_PRODUCT_DESCRIPTION =
  'Dog club that holds scent work trials. Entry fees are collected through myK9Show.';

/** "Membership Organizations", the industry the treasurer guide told them to pick. */
export const CLUB_MCC = '8699';

export interface ClubAccountFacts {
  clubId: string;
  /** The club's name in myK9Show, sent as a starting value for its legal name. */
  clubName: string | null;
  /** The club's website on file, if any. */
  clubWebsite: string | null;
  /** The signed-in treasurer's email, a starting value for the account's email. */
  contactEmail: string | null;
  /** The treasurer's answer to "Does the club have its own tax ID (EIN)?"; undefined if not asked. */
  hasEin: boolean | undefined;
}

export interface ClubAccountOptions {
  /** Leave out the website, for a retry after Stripe refused it as invalid. */
  omitWebsite?: boolean;
}

/** The subset of Stripe's v1 AccountCreateParams this function sends. */
export interface ClubAccountCreateParams {
  country: 'US';
  controller: {
    stripe_dashboard: { type: 'express' };
    fees: { payer: 'application' };
    losses: { payments: 'application' };
  };
  capabilities: { card_payments: { requested: true }; transfers: { requested: true } };
  business_type?: 'non_profit' | 'individual';
  company?: { name: string };
  business_profile: {
    mcc: string;
    product_description: string;
    name?: string;
    url?: string;
  };
  email?: string;
  metadata: { club_id: string };
}

/**
 * A website Stripe may accept as `business_profile.url`, or null. Adds https://
 * to a bare domain ("heartlandscent.org") and drops anything that is not a
 * public http(s) address with a dotted host, so a typo on the club's page
 * cannot stop its treasurer from connecting a bank account.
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

function clean(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

/** The params for stripe.accounts.create. */
export function buildClubAccountRequest(
  facts: ClubAccountFacts,
  options: ClubAccountOptions = {}
): ClubAccountCreateParams {
  const name = clean(facts.clubName);
  const email = clean(facts.contactEmail);
  const website = options.omitWebsite ? null : normalizeClubWebsite(facts.clubWebsite);

  const params: ClubAccountCreateParams = {
    country: 'US',
    controller: {
      stripe_dashboard: { type: 'express' },
      fees: { payer: 'application' },
      losses: { payments: 'application' },
    },
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    business_profile: { mcc: CLUB_MCC, product_description: CLUB_PRODUCT_DESCRIPTION },
    metadata: { club_id: facts.clubId },
  };
  if (name) params.business_profile.name = name;
  if (website) params.business_profile.url = website;
  if (email) params.email = email;

  if (facts.hasEin === true) {
    params.business_type = 'non_profit';
    if (name) params.company = { name };
  } else if (facts.hasEin === false) {
    // No EIN: Stripe sets the account up in the treasurer's own name, with
    // their Social Security number. The club's name stays its public name.
    params.business_type = 'individual';
  }
  return params;
}
