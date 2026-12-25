import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { computeClubPermissions, hasClubAdminScope } from './clubPermissions';

/** The club page's Edit club rule, for a surface outside that page. */
export function useCanEditClub(clubId: string): boolean {
  const { userWithRoles } = useAuthContext();
  return computeClubPermissions({
    isClubAdmin: hasClubAdminScope(userWithRoles?.scopes, clubId),
    isSiteAdmin: userWithRoles?.roles?.includes(UserRole.SITE_ADMIN) ?? false,
  }).canEditClub;
}
