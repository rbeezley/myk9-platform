import React from 'react';
import { render, screen } from '@/test/utils/testUtils';
import { describe, it, expect, vi } from 'vitest';
import { PaymentStep } from '../index';
import { usePaymentMethodResolution } from '../usePaymentMethodResolution';
import type { PaymentStepProps } from '../types';

const zone = vi.hoisted(() => ({ isReady: true }));
vi.mock('@/hooks/useEntryWindowTimezone', () => ({
  useEntryWindowTimezone: () => ({
    timeZone: 'America/Chicago',
    isReady: zone.isReady,
    isUnavailable: false,
  }),
}));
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
        preEntryFee: '25',
        dayOfShowFee: '30',
        startDate: '2099-03-12',
        earlyDiscountEndsOn: '2099-03-03',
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

describe('PaymentStep: early-entry price line (MYK9-3101)', () => {
  it('states the date and the difference while the discount runs', () => {
    render(<PaymentStepHarness {...baseProps} />);
    expect(
      screen.getByText(
        'Early-entry price through Tuesday, March 3, 2099. After that the regular entry fee is $5 higher.'
      )
    ).toBeInTheDocument();
  });

  it('says nothing until the show zone is known', () => {
    zone.isReady = false;
    try {
      render(<PaymentStepHarness {...baseProps} />);
      expect(screen.queryByText(/early-entry price/i)).not.toBeInTheDocument();
    } finally {
      zone.isReady = true;
    }
  });

  it('says nothing on a random-draw entry, where nothing is due today', () => {
    render(<PaymentStepHarness {...baseProps} drawEntry />);
    expect(screen.queryByText(/early-entry price/i)).not.toBeInTheDocument();
  });

  it('says nothing on a waitlist-only selection, which takes no fee', () => {
    render(<PaymentStepHarness {...baseProps} waitlistOnly />);
    expect(screen.queryByText(/early-entry/i)).not.toBeInTheDocument();
  });
});
