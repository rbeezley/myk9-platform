import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import type { FeeCalculationResult } from '@/components/shows/RegistrationWorkflow/PaymentStep/types';
import type { PaymentMethod } from '@/types/show-registration-types';

/**
 * MYK9-3291: the Payment button names the method in force, the one the choices and the entries
 * panel show. A card pick the club cannot take falls back to check, and the button said
 * "Submit & pay" over a check entry until the method was picked again.
 */
const mocks = vi.hoisted(() => ({
  totals: { isPayableCard: false, amountDueCents: 0 },
}));

vi.mock('@/hooks/queries/usePlatformFeeRates', () => ({ usePlatformFeeRates: () => ({}) }));
vi.mock('@/components/shows/RegistrationWorkflow/EntriesPanel/EntriesPanel.helpers', () => ({
  computePaymentTotals: () => mocks.totals,
}));

import { usePaymentSubmitLabel } from './usePaymentAmountDue';

function labelFor({
  selected,
  effective,
  accountCheckPending = false,
  staff = false,
}: {
  selected: PaymentMethod | undefined;
  effective: PaymentMethod | '';
  accountCheckPending?: boolean;
  staff?: boolean;
}) {
  return renderHook(() =>
    usePaymentSubmitLabel({
      selectedMethod: selected,
      paymentResolution: {
        effectivePaymentMethod: effective,
        isOnBehalf: staff,
        accountCheckPending,
      },
      staffWorkflow: staff,
      waitlistOnly: false,
      feeCalculation: {} as FeeCalculationResult,
      capacityReady: true,
      feeTier: { isReady: true },
    })
  ).result.current;
}

describe('usePaymentSubmitLabel names the method in force', () => {
  beforeEach(() => {
    mocks.totals = { isPayableCard: false, amountDueCents: 0 };
  });

  it('says to bring a check when a card pick has fallen back to check', () => {
    expect(labelFor({ selected: 'credit_card', effective: 'check' })).toBe(
      'Submit, bring check to show'
    );
  });

  it('says cash when the fallback is cash', () => {
    expect(labelFor({ selected: 'credit_card', effective: 'cash' })).toBe(
      'Submit, pay cash at show'
    );
  });

  it('promises neither card nor check while the card pick waits on the club check', () => {
    expect(
      labelFor({ selected: 'credit_card', effective: 'check', accountCheckPending: true })
    ).toBe('Submit entry');
  });

  it('keeps the card amount when card is in force', () => {
    mocks.totals = { isPayableCard: true, amountDueCents: 9270 };
    expect(labelFor({ selected: 'credit_card', effective: 'credit_card' })).toBe('Pay $92.70');
  });

  it('keeps the staff card label', () => {
    expect(labelFor({ selected: 'credit_card', effective: 'credit_card', staff: true })).toBe(
      'Save entry, then take card'
    );
  });

  it('a check picked by hand reads the same as the fallback', () => {
    expect(labelFor({ selected: 'check', effective: 'check' })).toBe('Submit, bring check to show');
  });
});
