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
  readiness: { isSuccess: true, isPending: false, isFetching: false, data: true as boolean },
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/store/showStore', () => ({ useShowStore: mocks.useShowStore }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: mocks.useRegistrationPermissions,
}));
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: () => mocks.readiness,
}));

import {
  STAFF_CARD_FORM_HOLDS_MONEY_REASON,
  STAFF_CARD_NOT_PERMITTED_REASON,
  STAFF_CARD_OFFLINE_REASON,
  usePaymentMethodResolution,
} from '../usePaymentMethodResolution';
import type { PaymentMethod } from '@/types/show-registration-types';

const SHOW_ID = 'show-1';
const CLUB_ID = 'club-1';

function resolveFor(
  roles: UserRole[],
  staffWorkflow: boolean,
  paymentMethod: PaymentMethod | '' = 'credit_card',
  offlineFirst = false,
  formHoldsMoney = false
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
  return renderHook(() =>
    usePaymentMethodResolution(SHOW_ID, paymentMethod, {
      staffWorkflow,
      offlineFirst,
      formHoldsMoney,
    })
  ).result.current;
}

describe('usePaymentMethodResolution: card on a staff member’s own entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readiness = { isSuccess: true, isPending: false, isFetching: false, data: true };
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

  // MYK9-2931, Codex PR 5115: one answer for the staff picker, a restored draft and Submit.
  it('lets the staff wizard take a card where the club takes cards and she may ask for payment', () => {
    const staff = resolveFor([UserRole.SECRETARY], true);
    expect(staff.staffCardAvailable).toBe(true);
    expect(staff.staffCardUnavailableReason).toBeUndefined();
    expect(resolveFor([UserRole.SECRETARY], false).staffCardAvailable).toBe(false);
  });

  it('clears a restored staff card on the show-desk late entry, saying why', () => {
    const late = resolveFor([UserRole.SECRETARY], true, 'credit_card', true);
    expect(late.staffCardAvailable).toBe(false);
    expect(late.effectivePaymentMethod).toBe('');
    expect(late.staffCardUnavailableReason).toBe(STAFF_CARD_OFFLINE_REASON);
  });

  it('clears a staff card for someone who may not ask for payment on this show', () => {
    const outsider = resolveFor([], true);
    expect(outsider.staffCardAvailable).toBe(false);
    expect(outsider.effectivePaymentMethod).toBe('');
    expect(outsider.staffCardUnavailableReason).toBe(STAFF_CARD_NOT_PERMITTED_REASON);
  });

  it('never turns a staff card into check at the show when the club cannot take cards', () => {
    mocks.readiness = { isSuccess: true, isPending: false, isFetching: false, data: false };
    const staff = resolveFor([UserRole.SECRETARY], true);
    expect(staff.effectivePaymentMethod).toBe('');
    expect(staff.staffCardUnavailableReason).toBe(
      "Online card payment isn't available for this club. Choose check or cash instead."
    );
    // The exhibitor's own fallback is unchanged.
    expect(resolveFor([UserRole.SECRETARY], false).effectivePaymentMethod).toBe('check');
  });

  it('holds a staff card out of force while the club check loads, then lets it stand', () => {
    mocks.readiness = { isSuccess: false, isPending: true, isFetching: true, data: false };
    const loading = resolveFor([UserRole.SECRETARY], true);
    expect(loading.accountCheckPending).toBe(true);
    expect(loading.effectivePaymentMethod).toBe('');
    mocks.readiness = { isSuccess: true, isPending: false, isFetching: false, data: true };
    const ready = resolveFor([UserRole.SECRETARY], true);
    expect(ready.accountCheckPending).toBe(false);
    expect(ready.effectivePaymentMethod).toBe('credit_card');
  });

  // agy PR 5115: the card page opens only after the form's balance is read, which needs the right
  // to record money on this show (a secretary of its club or a site admin); a club admin alone
  // is not offered card rather than saving an entry whose card page never opens.
  it('does not offer a staff card to a club admin without the secretary role', () => {
    const admin = resolveFor([UserRole.CLUB_ADMIN], true);
    expect(admin.canUseDeskPaymentActions).toBe(true);
    expect(admin.staffCardAvailable).toBe(false);
    expect(admin.effectivePaymentMethod).toBe('');
    expect(admin.staffCardUnavailableReason).toBe(STAFF_CARD_NOT_PERMITTED_REASON);
    expect(resolveFor([UserRole.SITE_ADMIN], true).staffCardAvailable).toBe(true);
  });

  // agy PR 5115 round 2: the confirmed form read is part of the one eligibility answer, so the
  // picker, the entries panel, a restored draft and Submit all drop the card together.
  it('clears a staff card when the owner’s form already holds money, saying why', () => {
    const held = resolveFor([UserRole.SECRETARY], true, 'credit_card', false, true);
    expect(held.staffCardAvailable).toBe(false);
    expect(held.effectivePaymentMethod).toBe('');
    expect(held.staffCardUnavailableReason).toBe(STAFF_CARD_FORM_HOLDS_MONEY_REASON);
  });
});
