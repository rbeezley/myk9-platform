import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-1875: who is offered the desk payment actions ("Secretary Payment", "Group/Club
 * Payment", "Free entry"). The server accepts them only from this show's officials
 * (`v_is_official` in submit_show_entries), so a global role is not enough: a club A
 * secretary entering a dog at a club B show must not be offered them.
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
  useClubStripePaymentReadiness: () => ({ isSuccess: true, data: false }),
}));

import { usePaymentMethodResolution } from '../usePaymentMethodResolution';

const SHOW_ID = 'show-b';
const CLUB_A = 'club-a';
const CLUB_B = 'club-b';

function scope(role: UserRole, clubId: string) {
  return { scopeType: ScopeType.CLUB, scopeId: clubId, roleId: role };
}

function setup(args: {
  roles: UserRole[];
  scopes: ReturnType<typeof scope>[];
  showClub?: string;
  otherShows?: { id: string; clubId: string }[];
}) {
  mocks.useAuthContext.mockReturnValue({
    hasRole: (role: UserRole) => args.roles.includes(role),
    userWithRoles: { scopes: args.scopes },
  });
  mocks.useRegistrationPermissions.mockReturnValue({
    isSecretary: args.roles.includes(UserRole.SECRETARY),
    isClubAdmin: args.roles.includes(UserRole.CLUB_ADMIN),
    isSiteAdmin: args.roles.includes(UserRole.SITE_ADMIN),
  });
  mocks.useShowStore.mockReturnValue({
    shows: [
      { id: SHOW_ID, clubId: args.showClub ?? CLUB_B, juniorHandlerFee: '15' },
      ...(args.otherShows ?? []),
    ],
  });
  return renderHook(() => usePaymentMethodResolution(SHOW_ID, 'cash', { staffWorkflow: true }))
    .result.current;
}

describe('usePaymentMethodResolution canUseDeskPaymentActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is offered to a secretary appointed at the show's club", () => {
    const result = setup({
      roles: [UserRole.SECRETARY],
      scopes: [scope(UserRole.SECRETARY, CLUB_B)],
    });
    expect(result.canUseDeskPaymentActions).toBe(true);
  });

  it('is not offered to a secretary of another club', () => {
    const result = setup({
      roles: [UserRole.SECRETARY],
      scopes: [scope(UserRole.SECRETARY, CLUB_A)],
    });
    expect(result.canUseDeskPaymentActions).toBe(false);
  });

  it("is offered to a club admin of the show's club", () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [scope(UserRole.CLUB_ADMIN, CLUB_B)],
    });
    expect(result.canUseDeskPaymentActions).toBe(true);
  });

  it('is not offered to a club admin of another club', () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [scope(UserRole.CLUB_ADMIN, CLUB_A)],
    });
    expect(result.canUseDeskPaymentActions).toBe(false);
  });

  it('is offered to a club admin granted for another show of the same club (MYK9-1886)', () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [{ scopeType: ScopeType.SHOW, scopeId: 'show-a', roleId: UserRole.CLUB_ADMIN }],
      otherShows: [{ id: 'show-a', clubId: CLUB_B }],
    });
    expect(result.canUseDeskPaymentActions).toBe(true);
  });

  it('is offered to a show-pinned club admin whose anchoring show is gone (club_id on the grant)', () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [
        {
          scopeType: ScopeType.SHOW,
          scopeId: 'show-gone',
          roleId: UserRole.CLUB_ADMIN,
          clubId: CLUB_B,
        },
      ] as unknown as ReturnType<typeof scope>[],
    });
    expect(result.canUseDeskPaymentActions).toBe(true);
  });

  it('is not offered to a show-pinned club admin whose grant belongs to another club', () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [
        {
          scopeType: ScopeType.SHOW,
          scopeId: 'show-gone',
          roleId: UserRole.CLUB_ADMIN,
          clubId: CLUB_A,
        },
      ] as unknown as ReturnType<typeof scope>[],
    });
    expect(result.canUseDeskPaymentActions).toBe(false);
  });

  it('is not offered to a club admin granted for a show of another club', () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [{ scopeType: ScopeType.SHOW, scopeId: 'show-a', roleId: UserRole.CLUB_ADMIN }],
      otherShows: [{ id: 'show-a', clubId: CLUB_A }],
    });
    expect(result.canUseDeskPaymentActions).toBe(false);
  });

  it('is offered to a site admin', () => {
    expect(setup({ roles: [UserRole.SITE_ADMIN], scopes: [] }).canUseDeskPaymentActions).toBe(true);
  });

  it('is not offered to an exhibitor', () => {
    expect(setup({ roles: [UserRole.EXHIBITOR], scopes: [] }).canUseDeskPaymentActions).toBe(false);
  });
});

/**
 * MYK9-2520: recording money (the paid-at-desk choices) mirrors the server's
 * private.can_record_show_payment: a site admin, or a secretary of this show's club. A
 * club admin keeps the other desk actions but is refused a recorded payment there, so it
 * is not offered here.
 */
describe('usePaymentMethodResolution canRecordDeskPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is offered to a secretary appointed at the show's club", () => {
    const result = setup({
      roles: [UserRole.SECRETARY],
      scopes: [scope(UserRole.SECRETARY, CLUB_B)],
    });
    expect(result.canRecordDeskPayment).toBe(true);
  });

  it('is offered to a site admin', () => {
    expect(setup({ roles: [UserRole.SITE_ADMIN], scopes: [] }).canRecordDeskPayment).toBe(true);
  });

  it("is not offered to a club admin of the show's club without the secretary role", () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN],
      scopes: [scope(UserRole.CLUB_ADMIN, CLUB_B)],
    });
    expect(result.canUseDeskPaymentActions).toBe(true);
    expect(result.canRecordDeskPayment).toBe(false);
  });

  it('is not offered to a secretary of another club', () => {
    const result = setup({
      roles: [UserRole.SECRETARY],
      scopes: [scope(UserRole.SECRETARY, CLUB_A)],
    });
    expect(result.canRecordDeskPayment).toBe(false);
  });
});

describe('usePaymentMethodResolution canRecordDeskPayment, mixed roles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // MYK9-2632: the server records money only for a secretary of THIS show's club
  // (public.is_show_operator), so this person is refused there and is not offered it here.
  it("is not offered to a club admin of the show's club who is a secretary at another club", () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN, UserRole.SECRETARY],
      scopes: [scope(UserRole.CLUB_ADMIN, CLUB_B), scope(UserRole.SECRETARY, CLUB_A)],
    });
    expect(result.canRecordDeskPayment).toBe(false);
    // Junior fee eligibility keeps its own club-scoped rule.
    expect(result.canChargeJuniorFee).toBe(false);
  });

  it("is not offered to a secretary of another club who has no grant at the show's club", () => {
    const result = setup({
      roles: [UserRole.CLUB_ADMIN, UserRole.SECRETARY],
      scopes: [scope(UserRole.CLUB_ADMIN, CLUB_A), scope(UserRole.SECRETARY, CLUB_A)],
    });
    expect(result.canRecordDeskPayment).toBe(false);
  });
});
