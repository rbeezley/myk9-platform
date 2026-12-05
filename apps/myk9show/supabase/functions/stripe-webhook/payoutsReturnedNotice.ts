// Stripe turned a club's payouts back on: resolve that club's open "Stripe
// turned off payouts" alerts (MYK9-2540). They are live alerts: the condition
// they describe has cleared, so nobody should have to press Resolve, and an
// alert left open after payouts return reads as an outage that is not there.
//
// Every account.updated that reports payouts on resolves the open alerts of the
// clubs on that Stripe account. It does not wait for the false -> true
// transition: that is consumed once, so a failed resolve or a slow off-alert
// insert would leave the alert open for good. A resolve with nothing open does
// nothing, so a redelivery is harmless, and another club's alert stays open.
//
// Only an alert raised for THIS Stripe account (a club can hold a test and a
// live account) by an OLDER off event closes: Stripe can deliver events out of
// order, and an older "on" must never close a newer outage. An alert that does
// not record both (raised before MYK9-2540) cannot be checked, so it stays open
// for a person to resolve. Nothing here moves money.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import type { AlertMatch, OpenAlertRow } from '../_shared/alertResolve.ts';
import { PAYOUTS_ALERT_SOURCE, payoutsTurnedOffKeyPrefix } from './payoutsDisabledNotice.ts';

/** `resolveOperatorAlerts` from `_shared/alertAdmin.ts`, injected (it reads Deno.env at load). */
export type ResolveAlerts = (
  source: string,
  match: AlertMatch,
  note: string,
  only?: (row: OpenAlertRow) => boolean
) => Promise<number>;

export interface PayoutsReturnedDeps {
  /** The club ids on this Stripe account. */
  clubIdsForAccount: () => Promise<string[]>;
  resolveAlerts: ResolveAlerts;
  stripeAccountId: string;
  /** When Stripe created the payouts-on event. */
  eventCreatedAt: Date;
}

/** The note an auto-resolved payouts alert carries. */
export function payoutsReturnedNote(at: Date): string {
  return `Payouts returned: Stripe reported payouts enabled again at ${at.toISOString()}.`;
}

/** True when this payouts-on event is about the alert's account and came after its off event. */
export function payoutsOnClosesAlert(
  row: OpenAlertRow,
  stripeAccountId: string,
  eventCreatedAt: Date
): boolean {
  if (row.detail?.stripe_account_id !== stripeAccountId) return false;
  const offAt = row.detail?.stripe_event_created_at;
  const offTime = typeof offAt === 'string' ? Date.parse(offAt) : Number.NaN;
  return offTime < eventCreatedAt.getTime();
}

/** Never throws: a failure is logged and the next payouts-on event retries. Returns how many it resolved. */
export async function resolvePayoutsReturned(
  deps: PayoutsReturnedDeps,
  patch: { payouts_enabled: boolean }
): Promise<number> {
  if (!patch.payouts_enabled) return 0;
  let clubIds: string[];
  try {
    clubIds = await deps.clubIdsForAccount();
  } catch (err) {
    console.error('Payouts-returned club lookup failed:', err);
    return 0;
  }
  let resolved = 0;
  for (const clubId of clubIds) {
    try {
      resolved += await deps.resolveAlerts(
        PAYOUTS_ALERT_SOURCE,
        { dedupeKeyPrefix: payoutsTurnedOffKeyPrefix(clubId) },
        payoutsReturnedNote(deps.eventCreatedAt),
        row => payoutsOnClosesAlert(row, deps.stripeAccountId, deps.eventCreatedAt)
      );
    } catch (err) {
      console.error(`Payouts-returned alert resolve failed for club ${clubId}:`, err);
    }
  }
  return resolved;
}

/** The database side of the deps, for one Stripe account id. */
export function createPayoutsReturnedDeps(
  supabase: SupabaseClient,
  stripeAccountId: string,
  livemode: boolean,
  eventCreatedAt: Date,
  resolveAlerts: ResolveAlerts
): PayoutsReturnedDeps {
  return {
    clubIdsForAccount: async () => {
      const { data, error } = await supabase
        .from('club_stripe_accounts')
        .select('club_id')
        .eq('stripe_account_id', stripeAccountId)
        .eq('livemode', livemode);
      if (error) throw new Error(`club lookup for ${stripeAccountId}: ${error.message}`);
      return ((data ?? []) as Array<{ club_id: string }>).map(row => row.club_id);
    },
    resolveAlerts,
    stripeAccountId,
    eventCreatedAt,
  };
}
