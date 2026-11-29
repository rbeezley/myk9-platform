// Who may open Stripe's bank set-up for a club (MYK9-2542). Only that club's own admins:
// Stripe asks for the club's bank account and an officer's identity, which a site admin
// does not hold, and whatever is entered would be recorded under the caller's sign-in.
// A site admin who is not that club's admin is refused like anyone else (owner decision,
// 2026-11-13 "Bank set-up: stays with club admins"). Deno-free so it runs under vitest.

export const NOT_THIS_CLUBS_ADMIN_ERROR = 'Only this club’s admins can set up its bank account.';

export type OnboardAuthorization = { ok: true } | { ok: false; status: 403 | 500; error: string };

/**
 * `isClubAdmin` and `rpcError` are the result of `is_club_admin(club_id)` evaluated as the
 * caller. Anything but a clean `true` is a refusal; an RPC error is a backend failure, not a
 * permission answer, so it stays a 500 and the client does not send an admin chasing access.
 */
export function decideOnboardAuthorization(
  isClubAdmin: unknown,
  rpcError: unknown
): OnboardAuthorization {
  if (rpcError) return { ok: false, status: 500, error: 'Authorization check failed' };
  if (isClubAdmin !== true) return { ok: false, status: 403, error: NOT_THIS_CLUBS_ADMIN_ERROR };
  return { ok: true };
}
