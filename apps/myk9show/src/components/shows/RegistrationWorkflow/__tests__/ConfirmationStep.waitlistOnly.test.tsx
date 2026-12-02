/**
 * MYK9-2685: a "Join waitlist" filing writes no entry form and takes no payment. Its receipt is
 * built from what the server filed: no confirmation number, no payment summary, and the text and
 * HTML receipts never name the payment method the hidden picker held.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ConfirmationStep } from '../ConfirmationStep';
import {
  generateReceiptHtml,
  generateReceiptText,
  WAITLIST_REQUEST_PAYMENT,
  type ReceiptData,
} from '../ConfirmationStep.helpers';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', name: 'Rover', callName: 'Rover' }] }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({ shows: [{ id: 'show-1', name: 'Fall Trial', startDate: '2026-10-10' }] }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: () => ({ trials: [{ id: 'trial-1', name: 'Trial 1', trialDate: '2026-10-10' }] }),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({
    classes: [{ id: 'class-1', trialId: 'trial-1', className: 'Interior Novice A' }],
  }),
}));
vi.mock('../RegistrationManagementPanel', () => ({
  RegistrationManagementPanel: () => null,
}));

const waitlisted = {
  dogId: 'dog-1',
  classId: 'class-1',
  outcome: 'waitlisted' as const,
  entryId: null,
  waitlistEntryId: 'wait-1',
  waitlistPosition: 2,
  feeCents: 0,
  capacityOverride: false,
};

describe('ConfirmationStep after Join waitlist (MYK9-2685)', () => {
  it('shows no confirmation number and no payment summary', () => {
    render(
      <ConfirmationStep
        registrationNumber={undefined}
        classSelections={[
          { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
        ]}
        documents={[]}
        paymentMethod="credit_card"
        paymentStatus={PaymentStatus.PENDING}
        entryStatus={EntryStatus.PENDING}
        totalFees={0}
        showId="show-1"
        entryOutcomes={[waitlisted]}
      />
    );

    expect(screen.getByText('Added to the waitlist')).toBeInTheDocument();
    expect(screen.queryByText(/REG-/)).not.toBeInTheDocument();
    expect(screen.queryByText('Payment Summary')).not.toBeVisible();
    expect(screen.queryByText('Credit/Debit Card')).not.toBeInTheDocument();
  });
});

describe('waitlist-request receipts (MYK9-2685)', () => {
  const data: ReceiptData = {
    registrationNumber: '',
    showName: 'Fall Trial',
    showClub: 'Club',
    showDate: '10/10/2026',
    showLocation: 'Here',
    dogs: [],
    totalFees: 0,
    paymentMethod: WAITLIST_REQUEST_PAYMENT,
    paymentStatus: PaymentStatus.PENDING,
    entryStatus: EntryStatus.PENDING,
    generatedAt: 'now',
  };

  it('names no payment method and prints no confirmation number', () => {
    for (const receipt of [generateReceiptText(data), generateReceiptHtml(data)]) {
      expect(receipt).toContain('None due (waitlist request)');
      expect(receipt).not.toContain('Credit/Debit Card');
      expect(receipt).not.toMatch(/Confirmation (number|#)/i);
    }
  });
});
