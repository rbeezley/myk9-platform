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
import { STAFF_CARD_FORM_HOLDS_MONEY_REASON } from '../usePaymentMethodResolution';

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
  staffCardAvailable: boolean;
  staffCardUnavailableReason?: string;
  noEntryFeeSet?: boolean;
  formHeldCents?: number | null;
}) {
  return render(
    <PaymentStep
      staffWorkflow
      formHeldCents={args.formHeldCents ?? null}
      paymentResolution={makePaymentResolution({
        paymentMethod: 'check',
        cardCheckoutAvailable: args.staffCardAvailable,
        staffCardAvailable: args.staffCardAvailable,
        staffCardUnavailableReason: args.staffCardUnavailableReason,
        noEntryFeeSet: args.noEntryFeeSet ?? false,
        isOnBehalf: true,
        canUseDeskPaymentActions: true,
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
    const { user } = renderStaffStep({ staffCardAvailable: true });

    await user.click(cardChoice()!);

    expect(onPaymentMethodChange).toHaveBeenLastCalledWith('credit_card');
  });

  // Codex PR 5115: the staff picker says why, as the exhibitor's does.
  it('is not offered when the resolution says no, and says why where the choice would be', () => {
    renderStaffStep({ staffCardAvailable: false, staffCardUnavailableReason: 'No cards here.' });
    expect(cardChoice()).toBeNull();
    expect(screen.getByRole('group', { name: 'Pay by card now' })).toHaveTextContent(
      'No cards here.'
    );
  });

  it('leaves an unpriced class to its own alert instead of saying it twice', () => {
    renderStaffStep({
      staffCardAvailable: false,
      staffCardUnavailableReason: 'No cards here.',
      noEntryFeeSet: true,
    });
    expect(screen.queryByRole('group', { name: 'Pay by card now' })).toBeNull();
  });

  it('is not offered when the entry form already holds money, and says where to take it', () => {
    renderStaffStep({ staffCardAvailable: true, formHeldCents: 1500 });
    expect(cardChoice()).toBeNull();
    expect(screen.getByRole('group', { name: 'Pay by card now' })).toHaveTextContent(
      STAFF_CARD_FORM_HOLDS_MONEY_REASON
    );
  });
});
