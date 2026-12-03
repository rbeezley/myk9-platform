/**
 * MYK9-2598 — refuse subscription checkout while Premium is included for everyone.
 *
 * `platform_settings.premium_included` is read on EVERY subscription request, not
 * once per deploy, so the refusal turns on in the same transaction as the switch
 * (plan: docs/plan-premium-free-at-launch.md, shape A). If the switch cannot be
 * read, the request is refused: nobody may be charged for something that might
 * be free. Entry checkout never calls this.
 *
 * Pure (no Deno, no Stripe) so vitest covers it; index.ts passes the read.
 */

/** Reason code the app keys its "everything is included" message on. */
export const PREMIUM_INCLUDED_CODE = 'premium_included';

export const PREMIUM_INCLUDED_MESSAGE =
  'Everything is included with your account. There is nothing to pay for.';

export const PREMIUM_SWITCH_UNREADABLE_MESSAGE =
  'Subscriptions are unavailable right now. Nobody has been charged. Please try again later.';

export type PremiumSwitchRead = () => PromiseLike<{
  data: { premium_included?: boolean | null } | null;
  error: { code?: string; message: string } | null;
}>;

export type PremiumIncludedDecision =
  | { kind: 'allow' }
  | {
      kind: 'refuse';
      status: number;
      body: { error: string; code?: string };
      diagnostic: string;
    };

export async function decideSubscriptionCheckout(
  readSwitch: PremiumSwitchRead
): Promise<PremiumIncludedDecision> {
  let result: Awaited<ReturnType<PremiumSwitchRead>>;
  try {
    result = await readSwitch();
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : String(error));
  }

  const { data, error } = result;
  if (error) return unreadable(`${error.code ?? 'no code'}: ${error.message}`);
  // No settings row at all: the server's helpers read that as "off", and so
  // does this. A row whose value is not a boolean is unreadable, not off.
  if (data === null) return { kind: 'allow' };
  if (typeof data.premium_included !== 'boolean') {
    return unreadable(`premium_included is ${String(data.premium_included)}`);
  }

  if (data.premium_included) {
    return {
      kind: 'refuse',
      status: 409,
      body: { error: PREMIUM_INCLUDED_MESSAGE, code: PREMIUM_INCLUDED_CODE },
      diagnostic: 'premium_included is on',
    };
  }
  return { kind: 'allow' };
}

function unreadable(diagnostic: string): PremiumIncludedDecision {
  return {
    kind: 'refuse',
    status: 503,
    body: { error: PREMIUM_SWITCH_UNREADABLE_MESSAGE },
    diagnostic: `premium_included unreadable (${diagnostic})`,
  };
}
