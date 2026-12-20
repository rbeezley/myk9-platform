import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@/test/utils/testUtils';
import { calculateTotalFees } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';

/**
 * MYK9-879 (Codex round 2): declarations are offered and priced from the EFFECTIVE
 * payment method, the value PaymentStep and the entries panel use, not the raw
 * selection. A restored draft that selected card while the club's Stripe readiness
 * is still pending is paying by check/cash for the moment.
 */
const mocks = vi.hoisted(() => ({
  readiness: { isSuccess: false, isPending: true, isFetching: true, data: undefined as unknown },
  isSiteAdmin: false,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ hasRole: () => false, userWithRoles: { scopes: [] } }),
}));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({
    isSecretary: false,
    isClubAdmin: false,
    isSiteAdmin: mocks.isSiteAdmin,
  }),
}));
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: () => mocks.readiness,
}));
const SHOW = {
  id: 'show-1',
  clubId: 'club-1',
  organization: 'AKC',
  acceptCheckPayments: true,
  acceptCashPayments: true,
  preEntryFee: '30',
  juniorHandlerFee: '15',
  startDate: '2099-05-01',
};
vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: [SHOW] }) }));

import {
  hasPaymentMethodInForce,
  isPaymentMethodSettling,
  useWizardJuniorDeclaration,
  wizardPaymentMode,
} from './useWizardJuniorDeclaration';

const selectedDogs = ['dog-1', 'dog-2'];
const classSelections = [
  { dogId: 'dog-1', trialId: 't1', selectedClasses: [{ classId: 'c1' }] },
  { dogId: 'dog-2', trialId: 't1', selectedClasses: [{ classId: 'c1' }] },
];
const classes = [{ id: 'c1', className: 'A' }];
const dogs = [
  { id: 'dog-1', name: 'Rocket' },
  { id: 'dog-2', name: 'Juno' },
];

function total(declared: ReadonlySet<string>) {
  return calculateTotalFees(
    selectedDogs,
    classSelections,
    dogs,
    classes,
    { preEntryFee: '30', juniorHandlerFee: '15', startDate: '2099-05-01' },
    new Set(),
    declared
  ).total;
}

function pendingStripe() {
  mocks.readiness = { isSuccess: false, isPending: true, isFetching: true, data: undefined };
}
function readyStripe() {
  mocks.readiness = { isSuccess: true, isPending: false, isFetching: false, data: true };
}

describe('useWizardJuniorDeclaration uses the EFFECTIVE payment method', () => {
  beforeEach(pendingStripe);

  function mount() {
    return renderHook(
      () =>
        useWizardJuniorDeclaration({
          showId: 'show-1',
          selectedDogs,
          selectedPaymentMethod: 'credit_card',
          show: SHOW,
          staffWorkflow: false,
        }),
      {}
    );
  }

  it('restored draft with card selected while Stripe is pending: effective is check, nothing offered or priced', () => {
    const hook = mount();
    // Restore the draft's ticks (what handleDraftLoaded does).
    act(() => hook.result.current.setJuniorHandlerDogs(['dog-1']));

    expect(hook.result.current.paymentResolution.effectivePaymentMethod).toBe('check');
    expect(hook.result.current.canDeclareJuniorHandler).toBe(false);
    expect(hook.result.current.juniorHandlerDogIds.size).toBe(0);
    // Totals are normal.
    expect(total(hook.result.current.juniorHandlerDogIds)).toBe(60);
  });

  it('when Stripe becomes ready the declarations apply again, none lost', () => {
    const hook = mount();
    act(() => hook.result.current.setJuniorHandlerDogs(['dog-1']));
    expect(hook.result.current.juniorHandlerDogIds.size).toBe(0);

    readyStripe();
    hook.rerender();

    expect(hook.result.current.paymentResolution.effectivePaymentMethod).toBe('credit_card');
    expect(hook.result.current.canDeclareJuniorHandler).toBe(true);
    expect([...hook.result.current.juniorHandlerDogIds]).toEqual(['dog-1']);
    expect(total(hook.result.current.juniorHandlerDogIds)).toBe(45);
  });
});

describe('the payment helpers the wizard state reads (MYK9-2931)', () => {
  it('reads the staff late entry as offline-first, and only for staff', () => {
    expect(wizardPaymentMode('secretary_new', true)).toEqual({
      staffWorkflow: true,
      offlineFirst: true,
    });
    expect(wizardPaymentMode('secretary_new', false)).toEqual({
      staffWorkflow: true,
      offlineFirst: false,
    });
    expect(wizardPaymentMode('exhibitor', true)).toEqual({
      staffWorkflow: false,
      offlineFirst: false,
    });
  });

  it('keeps Submit off in the staff wizard when the method in force is cleared', () => {
    expect(
      hasPaymentMethodInForce('credit_card', { isOnBehalf: true, effectivePaymentMethod: '' })
    ).toBe(false);
    expect(
      hasPaymentMethodInForce('credit_card', {
        isOnBehalf: true,
        effectivePaymentMethod: 'credit_card',
      })
    ).toBe(true);
    // The exhibitor page keeps reading its raw pick.
    expect(
      hasPaymentMethodInForce('credit_card', { isOnBehalf: false, effectivePaymentMethod: '' })
    ).toBe(true);
  });

  // MYK9-3291: only an exhibitor's card pick waiting on the club's card check holds Submit.
  it('settles only an exhibitor card pick while the club check is in flight', () => {
    const pending = { isOnBehalf: false, accountCheckPending: true };
    expect(isPaymentMethodSettling('credit_card', pending)).toBe(true);
    expect(isPaymentMethodSettling('check', pending)).toBe(false);
    expect(isPaymentMethodSettling(undefined, pending)).toBe(false);
    expect(isPaymentMethodSettling('credit_card', { ...pending, accountCheckPending: false })).toBe(
      false
    );
    // The staff wizard already holds a loading card out of force (hasPaymentMethodInForce).
    expect(isPaymentMethodSettling('credit_card', { ...pending, isOnBehalf: true })).toBe(false);
  });
});

// MYK9-2931/2934 (Codex PR 5115 round 2): the staff junior override is priced in the preview the
// card total reads, as submit prices it: every selected dog at the junior tier.
describe('the staff junior-fee override in the preview', () => {
  beforeEach(() => {
    readyStripe();
    mocks.isSiteAdmin = true;
  });
  afterEach(() => {
    mocks.isSiteAdmin = false;
  });

  function mountStaff(staffChargesJuniorFee: boolean) {
    return renderHook(() =>
      useWizardJuniorDeclaration({
        showId: 'show-1',
        selectedDogs,
        selectedPaymentMethod: 'credit_card',
        show: SHOW,
        staffWorkflow: true,
        staffChargesJuniorFee,
      })
    );
  }

  it('prices every selected dog at the junior tier when she ticks it', () => {
    const hook = mountStaff(true);
    expect([...hook.result.current.juniorHandlerDogIds].sort()).toEqual(['dog-1', 'dog-2']);
    expect(total(hook.result.current.juniorHandlerDogIds)).toBe(30);
  });

  it('prices nothing at the junior tier without the tick', () => {
    expect(mountStaff(false).result.current.juniorHandlerDogIds.size).toBe(0);
  });

  it('prices nothing for someone who may not charge the junior fee', () => {
    mocks.isSiteAdmin = false;
    expect(mountStaff(true).result.current.juniorHandlerDogIds.size).toBe(0);
  });
});
