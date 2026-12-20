import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';

/**
 * MYK9-3291: a show with no hosting club never runs the club card check, and a disabled query
 * reports `isPending` for good. Counting that as "still checking" held a card pick forever: the
 * choices showed Check while the button said "Submit & pay" and Submit would have filed the card.
 */
const mocks = vi.hoisted(() => ({
  useShowStore: vi.fn(),
  // A disabled TanStack v5 query with no data: pending, but nothing in flight.
  readiness: { isSuccess: false, isPending: true, isFetching: false, data: undefined as unknown },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ hasRole: () => false, userWithRoles: { scopes: [] } }),
}));
vi.mock('@/store/showStore', () => ({ useShowStore: mocks.useShowStore }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({
    isSecretary: false,
    isClubAdmin: false,
    isSiteAdmin: false,
  }),
}));
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: () => mocks.readiness,
}));

import { usePaymentMethodResolution } from '../usePaymentMethodResolution';

function resolve(shows: Array<{ id: string; clubId?: string }>) {
  mocks.useShowStore.mockReturnValue({ shows });
  return renderHook(() => usePaymentMethodResolution('s1', 'credit_card', { staffWorkflow: false }))
    .result.current;
}

describe('usePaymentMethodResolution: a show with no hosting club (MYK9-3291)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readiness = { isSuccess: false, isPending: true, isFetching: false, data: undefined };
  });

  it('is not still checking, so the card pick falls back to check for good', () => {
    const resolution = resolve([{ id: 's1', clubId: '' }]);
    expect(resolution.accountCheckPending).toBe(false);
    expect(resolution.cardCheckoutAvailable).toBe(false);
    expect(resolution.effectivePaymentMethod).toBe('check');
    expect(resolution.cardCheckoutUnavailableReason).toBe(
      "Online card payment isn't available because this show has no hosting club bank account. Choose check or cash instead."
    );
  });

  it('still waits while the show itself is not loaded yet', () => {
    expect(resolve([]).accountCheckPending).toBe(true);
  });

  it('still waits while a known club is being checked', () => {
    mocks.readiness = { isSuccess: false, isPending: true, isFetching: true, data: undefined };
    expect(resolve([{ id: 's1', clubId: 'c1' }]).accountCheckPending).toBe(true);
  });

  it('a club with no card account is answered, not pending, and falls back to check', () => {
    mocks.readiness = { isSuccess: true, isPending: false, isFetching: false, data: false };
    const resolution = resolve([{ id: 's1', clubId: 'c1' }]);
    expect(resolution.accountCheckPending).toBe(false);
    expect(resolution.effectivePaymentMethod).toBe('check');
  });
});
