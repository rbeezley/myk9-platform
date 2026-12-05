import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

// MYK9-2656: an unresolved club or unresolved roles is its own state, never "may not record".
// MYK9-2632: the right mirrors public.is_show_operator, a club-wide secretary of THIS club.
const mocks = vi.hoisted(() => ({
  useAuthContext: vi.fn(),
  useRegistrationPermissions: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: mocks.useRegistrationPermissions,
}));

import { useCanRecordDeskPayment, useDeskPaymentRecordRight } from '../useCanRecordDeskPayment';

function scope(roleId: UserRole, scopeType: ScopeType, scopeId: string, clubId?: string) {
  return { userId: 'u1', roleId, scopeType, scopeId, clubId, createdAt: new Date(0) };
}

function viewer(
  userWithRoles: { scopes: ReturnType<typeof scope>[] } | null,
  roles: { isSecretary?: boolean; isSiteAdmin?: boolean } = {}
) {
  mocks.useAuthContext.mockReturnValue({ userWithRoles });
  mocks.useRegistrationPermissions.mockReturnValue({
    isSecretary: roles.isSecretary ?? false,
    isSiteAdmin: roles.isSiteAdmin ?? false,
  });
}

function right(clubId: string | undefined) {
  return renderHook(() => useDeskPaymentRecordRight(clubId)).result.current;
}

function canRecord(clubId: string | undefined) {
  return renderHook(() => useCanRecordDeskPayment(clubId)).result.current;
}

const SECRETARY_OF_A = scope(UserRole.SECRETARY, ScopeType.CLUB, 'club-a');

describe('useDeskPaymentRecordRight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is undefined while the show club is unknown', () => {
    viewer({ scopes: [SECRETARY_OF_A] }, { isSecretary: true });
    expect(right(undefined)).toBeUndefined();
  });

  it('is undefined while the user roles are unresolved', () => {
    viewer(null);
    expect(right('club-a')).toBeUndefined();
  });

  it('is false for a resolved caller who may not record money', () => {
    viewer({ scopes: [] });
    expect(right('club-a')).toBe(false);
  });

  it('is true for a resolved secretary of the club', () => {
    viewer({ scopes: [SECRETARY_OF_A] }, { isSecretary: true });
    expect(right('club-a')).toBe(true);
  });
});

describe('useCanRecordDeskPayment (MYK9-2632, mirrors is_show_operator)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses a club admin of this club who is secretary of another club', () => {
    viewer(
      {
        scopes: [
          scope(UserRole.CLUB_ADMIN, ScopeType.CLUB, 'club-x'),
          scope(UserRole.SECRETARY, ScopeType.CLUB, 'club-y'),
        ],
      },
      { isSecretary: true }
    );
    expect(canRecord('club-x')).toBe(false);
    expect(canRecord('club-y')).toBe(true);
  });

  it('refuses a club admin with no secretary grant', () => {
    viewer({ scopes: [scope(UserRole.CLUB_ADMIN, ScopeType.CLUB, 'club-a')] });
    expect(canRecord('club-a')).toBe(false);
  });

  it('refuses a secretary pinned to one show (R3-b)', () => {
    viewer(
      { scopes: [scope(UserRole.SECRETARY, ScopeType.SHOW, 'show-1', 'club-a')] },
      { isSecretary: true }
    );
    expect(canRecord('club-a')).toBe(false);
  });

  it('refuses a club-wide trial_secretary, as the server does (owner decision 2026-12-05)', () => {
    viewer(
      {
        scopes: [
          {
            ...scope(UserRole.SECRETARY, ScopeType.CLUB, 'club-a'),
            roleId: 'trial_secretary' as UserRole,
          },
        ],
      },
      { isSecretary: true }
    );
    expect(canRecord('club-a')).toBe(false);
  });

  it('admits a site admin on any club', () => {
    viewer({ scopes: [] }, { isSiteAdmin: true });
    expect(canRecord('club-a')).toBe(true);
  });
});
