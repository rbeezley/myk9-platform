import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-2930: a show secretary entering her OWN dog on the exhibitor page was never offered
 * card. "On behalf" was read from her role flags, not from the wizard she is in. On the
 * exhibitor route the cart is her own, so stripe-checkout's ownership check passes and card
 * is offered as to any exhibitor; only the staff wizard (keying in someone else's entry)
 * withholds it.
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
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: () => ({ isSuccess: true, data: true }),
}));

import { usePaymentMethodResolution } from '../usePaymentMethodResolution';
import type { PaymentMethod } from '@/types/show-registration-types';

const SHOW_ID = 'show-1';
const CLUB_ID = 'club-1';

function resolveFor(
  roles: UserRole[],
  staffWorkflow: boolean,
  paymentMethod: PaymentMethod | '' = 'credit_card'
) {
  mocks.useAuthContext.mockReturnValue({
    hasRole: (role: UserRole) => roles.includes(role),
    userWithRoles: {
      scopes: roles.map(role => ({ scopeType: ScopeType.CLUB, scopeId: CLUB_ID, roleId: role })),
    },
  });
  mocks.useRegistrationPermissions.mockReturnValue({
    isSecretary: roles.includes(UserRole.SECRETARY),
    isClubAdmin: roles.includes(UserRole.CLUB_ADMIN),
    isSiteAdmin: roles.includes(UserRole.SITE_ADMIN),
  });
  mocks.useShowStore.mockReturnValue({ shows: [{ id: SHOW_ID, clubId: CLUB_ID }] });
  return renderHook(() => usePaymentMethodResolution(SHOW_ID, paymentMethod, { staffWorkflow }))
    .result.current;
}

describe('usePaymentMethodResolution: card on a staff member’s own entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['secretary', [UserRole.SECRETARY]],
    ['club admin', [UserRole.CLUB_ADMIN]],
    ['site admin', [UserRole.SITE_ADMIN]],
  ])('offers card to a %s entering on the exhibitor page', (_label, roles) => {
    const resolution = resolveFor(roles, false);
    expect(resolution.isOnBehalf).toBe(false);
    expect(resolution.cardCheckoutAvailable).toBe(true);
    expect(resolution.effectivePaymentMethod).toBe('credit_card');
  });

  // MYK9-2931: in the staff wizard the card is taken by payment link, not through her cart.
  it('offers card in the staff wizard too, still on behalf', () => {
    const resolution = resolveFor([UserRole.SECRETARY], true);
    expect(resolution.isOnBehalf).toBe(true);
    expect(resolution.cardCheckoutAvailable).toBe(true);
    expect(resolution.effectivePaymentMethod).toBe('credit_card');
  });

  it('does not offer the desk junior-fee override on her own entry', () => {
    expect(resolveFor([UserRole.SECRETARY], false).canChargeJuniorFee).toBe(false);
    expect(resolveFor([UserRole.SITE_ADMIN], false).canChargeJuniorFee).toBe(false);
    expect(resolveFor([UserRole.SECRETARY], true).canChargeJuniorFee).toBe(true);
  });

  it('shows her own entry no desk choices: they live in the staff wizard', () => {
    const own = resolveFor([UserRole.SECRETARY], false);
    expect(own.canUseDeskPaymentActions).toBe(false);
    expect(own.canRecordDeskPayment).toBe(false);
    const staff = resolveFor([UserRole.SECRETARY], true);
    expect(staff.canUseDeskPaymentActions).toBe(true);
    expect(staff.canRecordDeskPayment).toBe(true);
  });

  // Codex round 3: an older draft can restore a desk method; on her own entry it is not in force.
  it.each(['waived', 'secretary_paid', 'group_payment', 'form_money'] as const)(
    'clears a restored %s on her own entry, so Next asks for a payment choice',
    method => {
      expect(resolveFor([UserRole.SECRETARY], false, method).effectivePaymentMethod).toBe('');
      expect(resolveFor([UserRole.SECRETARY], true, method).effectivePaymentMethod).toBe(method);
    }
  );
});
