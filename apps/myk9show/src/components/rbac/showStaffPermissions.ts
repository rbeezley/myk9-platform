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

/**
 * Codes a guard may check with no show: every known code that is not a staff
 * code, plus `admin:manage`, the site-admin code the app reads but the
 * `PERMISSIONS` table does not list. A widened `string` is not one of them, so
 * a code read from a prop or a list must be typed (MYK9-2634).
 */
export type GlobalPermission = Exclude<Permission, ShowStaffPermission> | 'admin:manage';

type PermissionScope = { type: string; id: string };

/**
 * Does this person hold `code` for this show? Held globally (a global grant
 * satisfies any scope in `AuthContext.hasPermission`), in the show's club, or on
 * the show itself. A grant pinned to ANOTHER show of the same club does not
 * count here, for any role: whether a show-pinned club admin is club-wide is the
 * plan's open decision R3-a, so the guard fails closed until it is settled.
 */
export function holdsShowPermission(
  code: string,
  show: GuardShow,
  { hasPermission }: { hasPermission: (code: string, scope?: PermissionScope) => boolean }
): boolean {
  if (show.clubId && hasPermission(code, { type: 'club', id: show.clubId })) return true;
  return hasPermission(code, { type: 'show', id: show.id });
}
