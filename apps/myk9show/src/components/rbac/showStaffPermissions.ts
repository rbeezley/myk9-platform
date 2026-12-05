/**
 * Which permission codes are "staff on a show" (MYK9-2634, plan Rule 3).
 *
 * A club grants these codes to its secretary and club admin for ITS shows. An
 * unscoped check answers "does she hold the code in any club?", which let a
 * secretary of club A see club B's desk-payment choices (MYK9-2520). So
 * `PermissionGuard` takes a `show` for any of these codes, and a call site that
 * names one without a show does not compile.
 */
import { UserRole, type Permission } from '@/types/auth-types';
import { isRoleAssignmentCurrent } from '@/services/rbac/roleAssignment';

const CLUB_ADMIN: string = UserRole.CLUB_ADMIN;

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

interface ShowPermissionSources {
  hasPermission: (code: string, scope?: PermissionScope) => boolean;
  userRoles?: readonly ShowPinnedRole[] | undefined;
  userPermissions?: readonly ScopedPermission[] | undefined;
}

interface ShowPinnedRole {
  is_active: boolean;
  expires_at?: string | null;
  scope_type?: string | null;
  scope_id?: string | null;
  club_id?: string | null;
  role?: { name?: string | null } | null;
}

interface ScopedPermission {
  permission_code: string;
  role_name: string;
  scope_type: string;
  scope_id: string | null;
}

/**
 * Does this person hold `code` for this show? Held globally (a global grant
 * satisfies any scope in `AuthContext.hasPermission`), in the show's club, or on
 * the show itself. One more case mirrors `is_show_club_admin` (MYK9-1886): a
 * club admin pinned to one show of the club holds that grant club-wide, so a code
 * that role gives on its own show counts on every show of the same club. No other
 * show-pinned role is widened.
 */
export function holdsShowPermission(
  code: string,
  show: GuardShow,
  { hasPermission, userRoles = [], userPermissions = [] }: ShowPermissionSources
): boolean {
  if (show.clubId && hasPermission(code, { type: 'club', id: show.clubId })) return true;
  if (hasPermission(code, { type: 'show', id: show.id })) return true;
  if (!show.clubId) return false;
  return userRoles.some(
    role =>
      role.role?.name === CLUB_ADMIN &&
      role.scope_type === 'show' &&
      !!role.scope_id &&
      role.club_id === show.clubId &&
      isRoleAssignmentCurrent(role) &&
      userPermissions.some(
        p =>
          p.permission_code === code &&
          p.role_name === CLUB_ADMIN &&
          p.scope_type === 'show' &&
          p.scope_id === role.scope_id
      ) &&
      hasPermission(code, { type: 'show', id: role.scope_id })
  );
}
