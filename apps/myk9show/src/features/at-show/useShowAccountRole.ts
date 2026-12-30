/**
 * The account's role AT ONE SHOW (MYK9-3765). Ringside used the account's highest
 * role at any club, so a secretary of another club got staff buttons the server
 * (`ringside_update_entry`) refuses, sometimes only at sync.
 *
 * Mirrors the server: site admin; secretary or club admin of the show's club; a
 * judge assignment at this show; a steward grant for this show or its club.
 *
 * Offline-first: when this device cannot tell (club unknown), the account role
 * stands, as before, so a real secretary is never locked out at the ring. A judge
 * whose assignments cannot be read stays a judge for the same reason.
 */
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { UserRole } from '@/types/auth-types';
import { hasClubAdminGrant, hasScopedClubRole, hasScopedShowRole } from '@/utils/roleScopes';
import { useMyAtShowJudgeAssignments } from './useMyAtShowJudgeAssignments';

export interface ShowAccountRole {
  showRole: UserRole;
  /** Manages this show (site admin, or secretary / club admin of its club). */
  isManager: boolean;
  /** Holds the judge role anywhere: their scoring rests on a class assignment. */
  holdsJudgeRole: boolean;
  /** The answer may still change: hold anything that writes. */
  resolving: boolean;
}

export function useShowAccountRole(showId: string | undefined): ShowAccountRole {
  const { getUserRoles, hasRole, userWithRoles } = useAuthContext();
  const accountRoles = getUserRoles();
  const accountRole = getPrimaryRole(accountRoles);
  const holdsJudgeRole = accountRoles.includes(UserRole.JUDGE);
  // A steward cannot manage, but their grant is the club's, so the club is read for them too.
  const scope = useShowManageScope(showId, {
    alsoResolveClub: accountRoles.includes(UserRole.STEWARD),
  });
  // Also looked up for non-judge staff: a secretary elsewhere can be assigned here.
  const assignments = useMyAtShowJudgeAssignments(showId, {
    anyAccount: accountRole !== UserRole.EXHIBITOR,
  });

  const answer = (
    showRole: UserRole,
    { isManager = false, resolving = false } = {}
  ): ShowAccountRole => ({ showRole, isManager, holdsJudgeRole, resolving });

  if (accountRole === UserRole.EXHIBITOR) return answer(accountRole);
  if (hasRole(UserRole.SITE_ADMIN)) return answer(UserRole.SITE_ADMIN, { isManager: true });
  if (scope.canManage) {
    const clubAdmin =
      hasRole(UserRole.CLUB_ADMIN) && hasClubAdminGrant(userWithRoles, { clubId: scope.clubId });
    return answer(clubAdmin ? UserRole.CLUB_ADMIN : UserRole.SECRETARY, { isManager: true });
  }

  // Without the show's club, a club grant can be neither matched nor ruled out.
  const clubGrantRoles = [UserRole.SECRETARY, UserRole.CLUB_ADMIN, UserRole.STEWARD];
  const clubUnknown = !scope.clubId && clubGrantRoles.some(role => accountRoles.includes(role));
  const resolving =
    assignments.isLoading || (clubUnknown && (scope.status === 'resolving' || !showId));

  // Judge before steward: a judge who also stewards must not lose scoring while
  // their assignments are unread.
  if (assignments.assignedClassIds.size > 0) return answer(UserRole.JUDGE);
  if (holdsJudgeRole && (assignments.isUnknown || assignments.isLoading)) {
    return answer(UserRole.JUDGE, { resolving });
  }
  if (
    accountRoles.includes(UserRole.STEWARD) &&
    (hasScopedShowRole(userWithRoles, UserRole.STEWARD, showId) ||
      hasScopedClubRole(userWithRoles, UserRole.STEWARD, scope.clubId))
  ) {
    return answer(UserRole.STEWARD, { resolving: assignments.isLoading });
  }
  return answer(clubUnknown ? accountRole : UserRole.EXHIBITOR, { resolving });
}
