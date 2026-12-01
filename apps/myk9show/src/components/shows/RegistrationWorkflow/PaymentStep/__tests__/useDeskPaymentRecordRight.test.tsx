import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';

// MYK9-2656: an unresolved club or unresolved roles is its own state, never "may not record".
const mocks = vi.hoisted(() => ({
  useAuthContext: vi.fn(),
  useCanUseDeskPaymentActions: vi.fn(),
  useRegistrationPermissions: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: mocks.useRegistrationPermissions,
}));
vi.mock('../useCanUseDeskPaymentActions', () => ({
  useCanUseDeskPaymentActions: mocks.useCanUseDeskPaymentActions,
}));

import { useDeskPaymentRecordRight } from '../useCanRecordDeskPayment';

function right(clubId: string | undefined, userWithRoles: object | null, isSecretary: boolean) {
  mocks.useAuthContext.mockReturnValue({ userWithRoles });
  mocks.useRegistrationPermissions.mockReturnValue({ isSecretary, isSiteAdmin: false });
  mocks.useCanUseDeskPaymentActions.mockReturnValue(isSecretary);
  return renderHook(() => useDeskPaymentRecordRight(clubId)).result.current;
}

describe('useDeskPaymentRecordRight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is undefined while the show club is unknown', () => {
    expect(right(undefined, { scopes: [] }, true)).toBeUndefined();
  });

  it('is undefined while the user roles are unresolved', () => {
    expect(right('club-a', null, false)).toBeUndefined();
  });

  it('is false for a resolved caller who may not record money', () => {
    expect(right('club-a', { scopes: [] }, false)).toBe(false);
  });

  it('is true for a resolved secretary of the club', () => {
    expect(right('club-a', { scopes: [] }, true)).toBe(true);
  });
});
