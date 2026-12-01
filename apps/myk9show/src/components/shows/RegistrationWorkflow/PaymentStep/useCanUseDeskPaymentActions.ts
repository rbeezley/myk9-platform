import { useShowStore } from '@/store/showStore';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { hasScopedClubRole, hasClubAdminGrant } from '@/utils/roleScopes';
import { UserRole } from '@/types/auth-types';

/**
 * MYK9-2520: the one answer to "is this person an official of THIS show's club
 * (or a site admin)?". A global role code says nothing about this show, so the
 * paid-at-desk choices and the registration status panel read it alongside
 * their own permission code. Denied while the club is unknown.
 */
export function useCanUseDeskPaymentActions(clubId: string | undefined): boolean {
  const { shows = [] } = useShowStore();
  const { isSecretary, isClubAdmin, isSiteAdmin } = useRegistrationPermissions();
  const { userWithRoles } = useAuthContext();
  return (
    isSiteAdmin ||
    (isSecretary && hasScopedClubRole(userWithRoles, UserRole.SECRETARY, clubId)) ||
    (isClubAdmin && hasClubAdminGrant(userWithRoles, { clubId, shows }))
  );
}
