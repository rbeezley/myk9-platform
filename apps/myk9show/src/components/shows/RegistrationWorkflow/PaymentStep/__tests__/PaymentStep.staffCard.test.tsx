/**
 * MYK9-2931 (owner decision 2026-12-11): a secretary keying in a phone or mail-in entry may take
 * a card. The choice is offered only where the club takes cards, she may ask for a payment on
 * this show, and the entry is not the show-desk late entry saved on this device first.
 */
import React from 'react';
import { render, screen } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makePaymentResolution } from '@/test/utils/paymentResolution';
import { PaymentStep } from '../index';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', callName: 'Buddy' }] }),
}));
vi.mock('@/hooks/useEntryWindowTimezone', () => ({
  useEntryWindowTimezone: () => ({
    timeZone: 'America/New_York',
    isReady: true,
    isUnavailable: false,
  }),
}));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({}),
  REGISTRATION_PERMISSIONS: {
    MARK_PAYMENT: 'registration:mark_payment',
    MANAGE_PAYMENTS: 'registration:manage_payments',
    BULK_OPERATIONS: 'registration:bulk_operations',
  },
}));
vi.mock('@/components/rbac/PermissionGuard', () => ({
  PermissionGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const onPaymentMethodChange = vi.fn();

function renderStaffStep(args: {
  cardCheckoutAvailable: boolean;
  canUseDeskPaymentActions?: boolean;
  offlineFirst?: boolean;
}) {
  return render(
    <PaymentStep
      staffWorkflow
      offlineFirst={args.offlineFirst ?? false}
      paymentResolution={makePaymentResolution({
        paymentMethod: 'check',
        cardCheckoutAvailable: args.cardCheckoutAvailable,
        isOnBehalf: true,
        canUseDeskPaymentActions: args.canUseDeskPaymentActions ?? true,
        canRecordDeskPayment: true,
      })}
      selectedDogs={['dog-1']}
      paymentMethod="check"
      onPaymentMethodChange={onPaymentMethodChange}
      onPaymentDetailsChange={vi.fn()}
      getPaymentDetails={() => ({})}
    />
  );
}

const cardChoice = () => screen.queryByRole('button', { name: /^Credit or debit card/ });

describe("the secretary's card choice (MYK9-2931)", () => {
  beforeEach(() => {
    onPaymentMethodChange.mockClear();
  });

  it('records the card method when she picks it', async () => {
    const { user } = renderStaffStep({ cardCheckoutAvailable: true });

    await user.click(cardChoice()!);

    expect(onPaymentMethodChange).toHaveBeenLastCalledWith('credit_card');
  });

  it('is not offered when the club cannot take cards', () => {
    renderStaffStep({ cardCheckoutAvailable: false });
    expect(cardChoice()).toBeNull();
  });

  it('is not offered to someone who may not ask for a payment on this show', () => {
    renderStaffStep({ cardCheckoutAvailable: true, canUseDeskPaymentActions: false });
    expect(cardChoice()).toBeNull();
  });

  it('is not offered on the show-desk late entry, saved on this device first', () => {
    renderStaffStep({ cardCheckoutAvailable: true, offlineFirst: true });
    expect(cardChoice()).toBeNull();
  });
});
