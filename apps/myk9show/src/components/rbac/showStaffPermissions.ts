/**
 * Which permission codes are "staff on a show" (MYK9-2634, plan Rule 3).
 *
 * A club grants these codes to its secretary and club admin for ITS shows. An
 * unscoped check answers "does she hold the code in any club?", which let a
 * secretary of club A see club B's desk-payment choices (MYK9-2520). So
 * `PermissionGuard` takes a `show` for any of these codes, and a call site that
 * names one without a show does not compile.
 */
import type { Permission } from '@/types/auth-types';

export type ShowStaffPermission = Extract<
  Permission,
  | `registration:${string}`
  | `secretary:${string}`
  | 'show:update'
  | 'show:delete'
  | 'show:manage'
  | 'show:manage_entries'
  | 'check_in:manage_all'
>;

/** The show a staff permission is checked against. `clubId` is undefined while it resolves. */
export interface GuardShow {
  id: string;
  clubId: string | undefined;
}

/** `P` with every staff code removed; a staff code named without a show becomes `never`. */
export type NotShowStaff<P extends string> = P extends ShowStaffPermission ? never : P;

type PermissionScope = { type: string; id: string };

/**
 * The scopes a staff permission may be held at for this show: the show's club
 * (a club-wide grant) or the show itself (a show-pinned grant). A global grant
 * satisfies any scope in `AuthContext.hasPermission`, so a site admin passes.
 */
export function showPermissionScopes(show: GuardShow): PermissionScope[] {
  const scopes: PermissionScope[] = [{ type: 'show', id: show.id }];
  if (show.clubId) scopes.unshift({ type: 'club', id: show.clubId });
  return scopes;
}
