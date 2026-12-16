/**
 * MYK9-1822: staff on the exhibitor's own entry route record a desk payment or a
 * free entry through the Payment Method list itself (the separate "Payment at the
 * desk" card that repeated these choices was deleted). These pin that the list's
 * own options still emit the right method, and that "Already received" still
 * needs cash or check named before the entry saves.
 */
import React from 'react';
import { render, screen, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makePaymentResolution } from '@/test/utils/paymentResolution';
import type { PaymentMethod } from '@/types/show-registration-types';
import { PaymentStep } from '../index';
import {
  assertReceivedMethodChosen,
  RECEIVED_METHOD_REQUIRED_MESSAGE,
} from '@/features/registration/secretaryReceivedPayment';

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
vi.mock('@/components/rbac/PermissionGuard', () => ({
  PermissionGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const onPaymentMethodChange = vi.fn();
const onPaymentDetailsChange = vi.fn();

function renderStep(paymentMethod: PaymentMethod | '' = 'check', canRecordDeskPayment = true) {
  return render(
    <PaymentStep
      paymentResolution={makePaymentResolution({
        paymentMethod,
        canUseDeskPaymentActions: true,
        canRecordDeskPayment,
      })}
      selectedDogs={['dog-1']}
      paymentMethod={paymentMethod}
      onPaymentMethodChange={onPaymentMethodChange}
      onPaymentDetailsChange={onPaymentDetailsChange}
    />
  );
}

describe('desk choices in the Payment Method list (MYK9-1822)', () => {
  beforeEach(() => {
    onPaymentMethodChange.mockClear();
    onPaymentDetailsChange.mockClear();
  });

  it('"Secretary Payment (Already Received)" selects secretary_paid', async () => {
    const user = userEvent.setup();
    renderStep();

    await user.click(screen.getByText('Secretary Payment (Already Received)'));
    expect(onPaymentMethodChange).toHaveBeenCalledWith('secretary_paid');
  });

  it('"Free entry" selects waived', async () => {
    const user = userEvent.setup();
    renderStep();

    await user.click(screen.getByText('Free entry'));
    expect(onPaymentMethodChange).toHaveBeenCalledWith('waived');
  });

  it('a free entry promises no admin approval nobody gives', () => {
    renderStep('waived');
    expect(screen.queryByText(/admin approval/i)).toBeNull();
  });

  /**
   * Both submit paths refuse money with no channel named, through
   * `assertReceivedMethodChosen` (submitOfflineLateEntry.ts and
   * submitShowRegistration.ts), so staff must pick Cash or Check first.
   */
  it('"Already received" still needs cash or check chosen before the entry saves', async () => {
    const user = userEvent.setup();
    renderStep('secretary_paid');

    expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Check' })).toHaveAttribute('aria-pressed', 'false');
    expect(onPaymentDetailsChange).not.toHaveBeenCalled();
    expect(() => assertReceivedMethodChosen('secretary_paid', undefined, 35)).toThrow(
      RECEIVED_METHOD_REQUIRED_MESSAGE
    );

    await user.click(screen.getByRole('button', { name: 'Cash' }));
    const reported = onPaymentDetailsChange.mock.lastCall?.[0];
    expect(reported).toMatchObject({ receivedMethod: 'cash' });
    expect(() => assertReceivedMethodChosen('secretary_paid', reported, 35)).not.toThrow();
  });

  it('MYK9-3131: "Group/Club Payment" asks cash or check before the entry saves', async () => {
    const user = userEvent.setup();
    renderStep('group_payment');

    const toggle = screen.getByRole('group', { name: 'The club or group paid by' });
    expect(within(toggle).getByRole('button', { name: 'Check' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(() => assertReceivedMethodChosen('group_payment', undefined, 35)).toThrow(
      RECEIVED_METHOD_REQUIRED_MESSAGE
    );

    await user.click(within(toggle).getByRole('button', { name: 'Check' }));
    const reported = onPaymentDetailsChange.mock.lastCall?.[0];
    expect(reported).toMatchObject({ receivedMethod: 'check' });
    expect(() => assertReceivedMethodChosen('group_payment', reported, 35)).not.toThrow();
  });

  // MYK9-2520: a club admin of this show's club may make an entry free but may not
  // record money, so the page must pass the two flags through separately.
  it('offers Free entry but not Secretary Payment to someone who may not record money', () => {
    renderStep('secretary_paid', false);

    expect(screen.getByText('Free entry')).toBeInTheDocument();
    expect(screen.queryByText('Secretary Payment (Already Received)')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Received as' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cash' })).toBeNull();
  });

  it('offers nothing the owner kept off this step', () => {
    renderStep('waived');

    expect(screen.queryByText(/Change the total/i)).toBeNull();
    expect(screen.queryByText(/Reset to Pending/i)).toBeNull();
    expect(screen.queryByText(/Add to Waitlist/i)).toBeNull();
    expect(screen.queryByText(/Reason for Status Change/i)).toBeNull();
  });

  it('has no "Change the total" control on the default path', () => {
    renderStep();
    expect(screen.queryByLabelText(/Change the total/i)).toBeNull();
  });
});
