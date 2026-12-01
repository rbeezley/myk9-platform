import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-2520: the one hook the paid-at-desk choices and the registration status panel read.
 * It runs here against real `userWithRoles.scopes` shapes (utils/roleScopes), not a
 * stubbed answer.
 */
const mocks = vi.hoisted(() => ({
  useAuthContext: vi.fn(),
  useShowStore: vi.fn(),
  useRegistrationPermissions: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/store/showStore', () => ({ useShowStore: mocks.useShowStore }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: mocks.useRegistrationPermissions,
}));

import { useCanUseDeskPaymentActions } from '../useCanUseDeskPaymentActions';

const CLUB_A = 'club-a';
const CLUB_B = 'club-b';

type Scope = {
  scopeType: ScopeType;
  scopeId: string;
  roleId: UserRole;
  clubId?: string;
};
const clubScope = (roleId: UserRole, scopeId: string): Scope => ({
  scopeType: ScopeType.CLUB,
  scopeId,
  roleId,
});

function canUse(roles: UserRole[], scopes: Scope[], clubId: string | undefined) {
  mocks.useAuthContext.mockReturnValue({ userWithRoles: { scopes } });
  mocks.useRegistrationPermissions.mockReturnValue({
    isSecretary: roles.includes(UserRole.SECRETARY),
    isClubAdmin: roles.includes(UserRole.CLUB_ADMIN),
    isSiteAdmin: roles.includes(UserRole.SITE_ADMIN),
  });
  mocks.useShowStore.mockReturnValue({ shows: [{ id: 'show-a', clubId: CLUB_A }] });
  return renderHook(() => useCanUseDeskPaymentActions(clubId)).result.current;
}

describe('useCanUseDeskPaymentActions (MYK9-2520)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('a secretary scoped to club B is refused on a club A show', () => {
    expect(canUse([UserRole.SECRETARY], [clubScope(UserRole.SECRETARY, CLUB_B)], CLUB_A)).toBe(
      false
    );
  });

  it('a secretary scoped to club A is allowed on a club A show', () => {
    expect(canUse([UserRole.SECRETARY], [clubScope(UserRole.SECRETARY, CLUB_A)], CLUB_A)).toBe(
      true
    );
  });

  it('a site admin is allowed with no club scope at all', () => {
    expect(canUse([UserRole.SITE_ADMIN], [], CLUB_A)).toBe(true);
  });

  it('an unknown club id is refused, even for a scoped secretary', () => {
    expect(canUse([UserRole.SECRETARY], [clubScope(UserRole.SECRETARY, CLUB_A)], undefined)).toBe(
      false
    );
  });

  it('a club admin with a club A grant is allowed on a club A show, not on club B', () => {
    const scopes = [clubScope(UserRole.CLUB_ADMIN, CLUB_A)];
    expect(canUse([UserRole.CLUB_ADMIN], scopes, CLUB_A)).toBe(true);
    expect(canUse([UserRole.CLUB_ADMIN], scopes, CLUB_B)).toBe(false);
  });

  it('a club admin pinned to a show of the club is allowed on that club', () => {
    const scopes: Scope[] = [
      { scopeType: ScopeType.SHOW, scopeId: 'show-a', roleId: UserRole.CLUB_ADMIN, clubId: CLUB_A },
    ];
    expect(canUse([UserRole.CLUB_ADMIN], scopes, CLUB_A)).toBe(true);
  });

  it('a scope without the matching global role grants nothing', () => {
    expect(canUse([], [clubScope(UserRole.SECRETARY, CLUB_A)], CLUB_A)).toBe(false);
  });
});
