import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-2520: "not yet known" is not "denied". A desk method held while RBAC is still
 * loading (a rehydrated draft already marked paid at the desk) must survive until the
 * grants arrive; once they have, a method the person may not use is put out of force.
 */
const mocks = vi.hoisted(() => ({
  rbac: { isLoading: true, grants: [] as string[] },
  showClubId: 'club-a' as string | undefined,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: {
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-a', roleId: UserRole.SECRETARY }],
    },
  }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({ shows: [{ id: 'show-1', clubId: mocks.showClubId }] }),
}));
vi.mock('@/hooks/useRBAC', () => ({
  useRBAC: () => ({
    isLoading: mocks.rbac.isLoading,
    hasPermission: (code: string) => mocks.rbac.grants.includes(code),
  }),
}));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({ isSecretary: true, isClubAdmin: false, isSiteAdmin: false }),
}));
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: () => ({ isSuccess: true, data: false }),
}));

import { usePaymentMethodResolution } from '../usePaymentMethodResolution';

const effective = () =>
  renderHook(() => usePaymentMethodResolution('show-1', 'secretary_paid')).result.current
    .effectivePaymentMethod;

describe('usePaymentMethodResolution desk grants not yet known (MYK9-2520)', () => {
  beforeEach(() => {
    mocks.rbac.isLoading = true;
    mocks.rbac.grants = [];
    mocks.showClubId = 'club-a';
  });

  it('keeps secretary_paid while RBAC is loading', () => {
    expect(effective()).toBe('secretary_paid');
  });

  it('keeps secretary_paid while the show club is unknown', () => {
    mocks.rbac.isLoading = false;
    mocks.showClubId = undefined;
    expect(effective()).toBe('secretary_paid');
  });

  it('clears it once RBAC has loaded without mark_payment', () => {
    mocks.rbac.isLoading = false;
    expect(effective()).toBe('');
  });

  it('keeps it once RBAC has loaded with mark_payment', () => {
    mocks.rbac.isLoading = false;
    mocks.rbac.grants = ['registration:mark_payment'];
    expect(effective()).toBe('secretary_paid');
  });
});
