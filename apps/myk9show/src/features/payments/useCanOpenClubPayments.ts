import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { hasClubAdminGrant } from '@/utils/roleScopes';
import {
  computeClubPermissions,
  hasClubAdminScope,
} from '@/components/clubs/ClubDetails/clubPermissions';

/** The club's Payments tab (the old /club-admin/payments page now lives there). */
export function clubPaymentsHref(clubId: string): string {
  return `/clubs/${clubId}?tab=payments`;
}

export const CLUB_PAYMENTS_LINK_LABEL = 'Open Payments';

/**
 * Whether the signed-in person is an admin of THIS club (MYK9-2542). Site admin does not count:
 * bank set-up stays with the club's own admins, and `stripe-connect-onboard` refuses anyone else.
 * Read from the cached role scopes, so it also answers offline.
 */
export function useIsThisClubsAdmin(clubId: string | undefined): boolean {
  const { userWithRoles } = useAuthContext();
  if (!clubId || !userWithRoles) return false;
  // The client mirror of is_club_admin(club_id), show-pinned grants of this club included.
  return hasClubAdminGrant(userWithRoles, { clubId });
}

/**
 * Whether the signed-in person can open this club's Payments tab: the same rule the club page
 * uses to show it (`canManageMembers`, i.e. club admin for THIS club, or a site admin). A show
 * secretary who is not a club admin cannot, so links to the tab must not be offered to her.
 * Read from the cached role scopes, so it also answers offline.
 */
export function useCanOpenClubPayments(clubId: string | undefined): boolean {
  const { userWithRoles } = useAuthContext();
  if (!clubId || !userWithRoles) return false;
  const isSiteAdmin = userWithRoles.roles?.includes(UserRole.SITE_ADMIN) ?? false;
  const { canManageMembers } = computeClubPermissions({
    isClubAdmin: hasClubAdminScope(userWithRoles.scopes, clubId),
    isSiteAdmin,
  });
  return canManageMembers || isSiteAdmin;
}
