/**
 * MYK9-3064 — refuse a card cart whose new lines lack a required club waiver.
 *
 * Card fulfilment files entries as the service role after Stripe takes the money, and the
 * entries waiver trigger skips the service role. So the check runs here, before any spot hold
 * or Stripe session: `cart_waivers_missing` (the same rule as the entries trigger) names each
 * dog on a new line that has not accepted every waiver the show requires.
 *
 * Fails closed: a read that errors refuses the cart, because nobody may pay for an entry the
 * server would not have filed. One exception: the function not existing yet (this code live
 * before its migration). No show can require a waiver until a later migration switches the
 * library on, so there is nothing to check, and card checkout must not stop for everyone.
 *
 * Pure (no Deno, no Stripe) so vitest covers it; index.ts passes the RPC.
 */

/** Reason code the app keys its "accept the waiver first" message on. */
export const WAIVER_REQUIRED_CODE = 'waiver_required';

export const WAIVER_CHECK_FAILED_MESSAGE =
  'We could not confirm the club waivers for this entry. Nobody has been charged. Please try again.';

export interface MissingWaiverRow {
  dog_id: string;
  call_name: string | null;
  waiver_titles: string | null;
}

export type CartWaiversRead = () => PromiseLike<{
  data: MissingWaiverRow[] | null;
  error: { code?: string; message: string } | null;
}>;

export type CartWaiverDecision =
  | { kind: 'allow'; diagnostic?: string }
  | {
      kind: 'refuse';
      status: number;
      body: { error: string; code?: string };
      diagnostic?: string;
    };

/** PostgREST's "no such function" (schema cache) and Postgres's undefined_function. */
const FUNCTION_MISSING_CODES = new Set(['PGRST202', '42883']);

/** "Accept Grounds rules for Biscuit before paying. ..." */
export function describeMissingWaivers(rows: readonly MissingWaiverRow[]): string {
  const lines = rows.map(row => {
    const dog = row.call_name?.trim() || 'your dog';
    const titles = row.waiver_titles?.trim() || 'the club waiver';
    return `${titles} for ${dog}`;
  });
  return `Accept ${lines.join('; ')} before paying. Go back to your entry, read the waiver and tick the box. Nobody has been charged.`;
}

export async function decideCartWaivers(read: CartWaiversRead): Promise<CartWaiverDecision> {
  const { data, error } = await read();
  if (error) {
    if (error.code && FUNCTION_MISSING_CODES.has(error.code)) {
      return {
        kind: 'allow',
        diagnostic: `cart_waivers_missing is not deployed yet (${error.code}); no show can require a waiver`,
      };
    }
    return {
      kind: 'refuse',
      status: 500,
      body: { error: WAIVER_CHECK_FAILED_MESSAGE },
      diagnostic: `cart_waivers_missing failed (${error.code ?? 'no code'}): ${error.message}`,
    };
  }
  const rows = data ?? [];
  if (rows.length === 0) return { kind: 'allow' };
  return {
    kind: 'refuse',
    status: 409,
    body: { error: describeMissingWaivers(rows), code: WAIVER_REQUIRED_CODE },
  };
}
