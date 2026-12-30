/**
 * For at-show page tests that are not about show scoping: the account's role
 * stands at every show. Scoping itself is covered by
 * `useRingsideEffectiveRole.showScope.test.ts`.
 */
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import type { ShowAccountRole } from '../useShowAccountRole';

const MANAGERS: readonly UserRole[] = [
  UserRole.SITE_ADMIN,
  UserRole.SECRETARY,
  UserRole.CLUB_ADMIN,
];

/** Set `false` to model a secretary or club admin of some other club. */
export const stubScope = { managesShow: true };

export function useShowAccountRole(): ShowAccountRole {
  const { getUserRoles } = useAuthContext();
  const showRole = getPrimaryRole(getUserRoles());
  return {
    showRole,
    isManager: stubScope.managesShow && MANAGERS.includes(showRole),
    holdsJudgeRole: getUserRoles().includes(UserRole.JUDGE),
    resolving: false,
  };
}
