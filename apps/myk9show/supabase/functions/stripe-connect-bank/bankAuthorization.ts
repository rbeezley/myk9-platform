// Who may read or change a club's payout bank (MYK9-1984). Only that club's own admins, as
// for setting it up (MYK9-2542, owner decision 2026-11-13 "Bank set-up: stays with club
// admins"). Deno-free so it runs under vitest.

export const NOT_THIS_CLUBS_ADMIN_BANK_ERROR =
  'Only this club’s admins can see or change its bank account.';

export type BankAuthorization = { ok: true } | { ok: false; status: 403 | 500; error: string };

/**
 * `isClubAdmin` and `rpcError` are the result of `is_club_admin(club_id)` evaluated as the
 * caller. Anything but a clean `true` is a refusal; an RPC error stays a 500, so the client
 * does not send an admin chasing access they already have.
 */
export function decideBankAuthorization(
  isClubAdmin: unknown,
  rpcError: unknown
): BankAuthorization {
  if (rpcError) return { ok: false, status: 500, error: 'Authorization check failed' };
  if (isClubAdmin !== true)
    return { ok: false, status: 403, error: NOT_THIS_CLUBS_ADMIN_BANK_ERROR };
  return { ok: true };
}
