// "May this person act on this show?" asked of the database, not answered by hand (MYK9-2633,
// docs/plan-one-rule-one-place.md Rule 3). Deno-free so the four send functions' tests load it.
//
// `can_manage_show` is the one server rule for staff on a show: a site admin, a club admin of
// the show's club (a show-pinned club admin counts club-wide, R3-a / MYK9-1886) or a secretary
// appointed to the show's club. A secretary pinned to one show does not count (R3-b: the edge
// functions follow SQL). It applies is_active and expires_at itself, so no edge copy of the
// role list or its validity rules is left to drift.
//
// The RPC must run as the caller: the handler envelope's client is service-role, under which
// auth.uid() is null and the rule answers false for everyone. Pass `createCallerClient(req)`.

import { HttpError } from './http/responses.ts';

export const SHOW_STAFF_PREDICATE = 'can_manage_show';

/** A client that carries the caller's own JWT, so the predicate sees auth.uid(). */
export interface CallerRpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface ShowStaffRefusals {
  /** 403 text when the caller is not staff on this show. */
  forbidden: string;
  /** 500 text when the check itself failed; a failed check authorizes nobody. */
  checkFailed: string;
}

export async function assertShowStaff(
  client: CallerRpcClient,
  showId: string,
  refusals: ShowStaffRefusals
): Promise<void> {
  const { data, error } = await client.rpc(SHOW_STAFF_PREDICATE, { check_show_id: showId });
  if (error) {
    console.error('Show staff check failed', { showId, error });
    throw new HttpError(500, refusals.checkFailed);
  }
  if (data !== true) throw new HttpError(403, refusals.forbidden);
}
