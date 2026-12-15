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

export type WaiverRefusal = Extract<CartWaiverDecision, { kind: 'refuse' }>;

export interface RetireSessionDeps {
  /** releasePriorSessionForClassGate: expire an open session; refuse when one is paid or Stripe fails. */
  release: () => Promise<
    { kind: 'released' } | { kind: 'blocked'; status: number; error: string; diagnostic: string }
  >;
  /** Clear the cart's session link, only while it still names the retired session. */
  unlink: () => PromiseLike<{ error: unknown }>;
}

const UNSAFE_UPDATE_MESSAGE =
  'We could not safely update your entry. Please try again in a moment.';

/**
 * Before refusing, retire a Stripe page an earlier Pay opened for this cart: otherwise the
 * exhibitor could still pay on it for a dog the refusal names (Codex PR 5286). Same order as the
 * class gate: expire the session, then clear the link. A paid (processing) session, Stripe being
 * unreachable, or an unlink that fails answers with that refusal instead, so the link is kept and
 * nothing can pay twice.
 */
export async function refuseAfterRetiringSession(
  refusal: WaiverRefusal,
  priorSessionId: string | null,
  deps: RetireSessionDeps
): Promise<{ status: number; body: { error: string; code?: string }; diagnostic?: string }> {
  if (priorSessionId) {
    const release = await deps.release();
    if (release.kind === 'blocked') {
      return {
        status: release.status,
        body: { error: release.error },
        diagnostic: release.diagnostic,
      };
    }
    const { error } = await deps.unlink();
    if (error) {
      return {
        status: 503,
        body: { error: UNSAFE_UPDATE_MESSAGE },
        diagnostic: `Could not unlink session ${priorSessionId}: ${JSON.stringify(error)}`,
      };
    }
  }
  return { status: refusal.status, body: refusal.body, diagnostic: refusal.diagnostic };
}
