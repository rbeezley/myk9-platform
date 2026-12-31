import React from 'react';
import { render, screen } from '@/test/utils/testUtils';
import { describe, it, expect, vi } from 'vitest';
import { PaymentStep } from '../index';
import { usePaymentMethodResolution } from '../usePaymentMethodResolution';
import type { PaymentStepProps } from '../types';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [] }),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({ classes: [] }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: vi.fn(() => ({
    shows: [
      {
        id: 'show-1',
        clubId: 'club-1',
        organization: 'AKC',
        acceptCheckPayments: true,
        acceptCashPayments: true,
      },
    ],
  })),
}));
vi.mock('@/features/payments/useClubStripeAccount', () => ({
  useClubStripePaymentReadiness: vi.fn(() => ({
    data: true,
    isPending: false,
    isFetching: false,
    isError: false,
    isSuccess: true,
  })),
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
vi.mock('@/hooks/queries/useOrganizationAgreement', () => ({
  useOrganizationAgreement: () => ({
    data: { organization: 'AKC', agreement_text: 'Test agreement text' },
    isLoading: false,
    isError: false,
    isFetching: false,
    isSuccess: true,
    isPlaceholderData: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('../StaffSpotsCheckAlert', () => ({
  StaffSpotsCheckAlert: () => <p>spots check</p>,
}));

function PaymentStepHarness(props: Omit<PaymentStepProps, 'paymentResolution'>) {
  const paymentResolution = usePaymentMethodResolution(props.showId, props.paymentMethod, {
    staffWorkflow: props.staffWorkflow ?? false,
  });
  return <PaymentStep {...props} paymentResolution={paymentResolution} />;
}

const baseProps = {
  selectedDogs: [],
  paymentMethod: '' as const,
  onPaymentMethodChange: vi.fn(),
  showId: 'show-1',
};

// MYK9-1013: the alert makes the "free to join" promise, qualified by "just
// for joining" (a paid dog that overflowed a cart is charged and refunded).
describe('PaymentStep — wait-list is free copy (MYK9-1013)', () => {
  it('tells the exhibitor joining a wait list is free and what happens next', () => {
    render(<PaymentStepHarness {...baseProps} waitlistClassIds={new Set(['class-1'])} />);
    const alert = screen.getByText(/joining a waitlist is free/i);
    expect(alert.textContent).toBe(
      'Good news: joining a waitlist is free. You’re never charged just for joining, so the waitlist classes in your selection cost nothing today. If a spot opens, we’ll let you know, and you pay only if you decide to claim it.'
    );
  });

  it('does not claim "never charged" without the "just for joining" qualifier', () => {
    render(<PaymentStepHarness {...baseProps} waitlistClassIds={new Set(['class-1'])} />);
    expect(document.body.textContent).not.toMatch(/never charged(?! just for joining)/i);
  });

  // MYK9-2685: the submit needs no method for a waitlist-only selection.
  it('asks for no payment method when every selected class is a waitlist request', () => {
    render(
      <PaymentStepHarness {...baseProps} waitlistClassIds={new Set(['class-1'])} waitlistOnly />
    );
    expect(screen.getByText(/joining a waitlist is free/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Credit\/Debit Card/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/select a payment method/i)).not.toBeInTheDocument();
  });

  it('keeps the picker for a mixed cart with a waitlist request', () => {
    render(
      <PaymentStepHarness
        {...baseProps}
        paymentMethod="credit_card"
        waitlistClassIds={new Set(['class-1'])}
      />
    );
    expect(screen.getByRole('button', { name: /Credit\/Debit Card/i })).toBeInTheDocument();
  });

  it('shows nothing about wait lists when no selected class is a wait-list request', () => {
    render(<PaymentStepHarness {...baseProps} />);
    expect(screen.queryByText(/joining a waitlist is free/i)).not.toBeInTheDocument();
  });
});

// MYK9-3670: an unreadable count holds Submit for a waitlist choice too, so it must be said there.
describe('PaymentStep: the failed spots check', () => {
  it('is watched for a staff entry that is all waitlist requests', () => {
    render(<PaymentStepHarness {...baseProps} staffWorkflow waitlistOnly />);
    expect(screen.getByText('spots check')).toBeInTheDocument();
  });

  it.each([{}, { staffWorkflow: true, drawEntry: true }])(
    'is not for an exhibitor or a drawn entry: %o',
    props => {
      render(<PaymentStepHarness {...baseProps} {...props} />);
      expect(screen.queryByText('spots check')).not.toBeInTheDocument();
    }
  );
});

// MYK9-3891 (owner, "Show it before they pay"): two of one exhibitor's dogs, one spot left.
describe('PaymentStep — a dog crowded out by this entry (MYK9-3891)', () => {
  const pepperWaits = {
    lineKey: 'pepper:ext',
    blocked: false,
    text: 'Pepper in Exterior Excellent: your other entries take the last spots, so this is a waitlist request. No payment is due for it now.',
  };

  it('names the dog whose entry is a wait-list request, and says joining is free', () => {
    render(<PaymentStepHarness {...baseProps} ownEntryCrowdingNotices={[pepperWaits]} />);
    expect(screen.getByTestId('own-entry-crowding')).toHaveAttribute('role', 'status');
    expect(screen.getByText(pepperWaits.text)).toBeInTheDocument();
    expect(screen.getByText(/joining a waitlist is free/i)).toBeInTheDocument();
  });

  it('names the dog that must be removed when the class takes no wait list', () => {
    const notice = { ...pepperWaits, blocked: true, text: 'Pepper in Exterior Excellent: remove.' };
    render(<PaymentStepHarness {...baseProps} ownEntryCrowdingNotices={[notice]} />);
    expect(screen.getByTestId('own-entry-crowding')).toHaveAttribute('role', 'alert');
    expect(screen.getByText(notice.text)).toBeInTheDocument();
    expect(screen.queryByText(/joining a waitlist is free/i)).not.toBeInTheDocument();
  });
});
