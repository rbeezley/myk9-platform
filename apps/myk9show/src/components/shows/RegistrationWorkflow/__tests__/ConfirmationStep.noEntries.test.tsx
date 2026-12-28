/**
 * MYK9-3670: a receipt on which nothing was entered names no payment, and a waitlist spot that got
 * no answer is never said to be missing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ConfirmationStep } from '../ConfirmationStep';
import { generateReceiptHtml, generateReceiptText } from '../ConfirmationStep.helpers';
import { WAITLIST_UNCONFIRMED_REASON } from '../entrySubmissionOutcomes';
import { noEntriesAddedMessage } from '@/pages/RegistrationWizardPage/noEntriesAddedMessage';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';

const panel = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', name: 'Rover', callName: 'Rover' }] }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({ shows: [{ id: 'show-1', name: 'Fall Trial', startDate: '2026-10-10' }] }),
}));
vi.mock('@/store/trialStore', () => ({ useTrialStore: () => ({ trials: [] }) }));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({ classes: [{ id: 'class-1', className: 'Container Novice' }] }),
}));
vi.mock('../RegistrationManagementPanel', () => ({
  RegistrationManagementPanel: (props: unknown) => {
    panel(props);
    return null;
  },
}));

const outcome = (over: Partial<EntrySubmissionOutcome>): EntrySubmissionOutcome => ({
  dogId: 'dog-1',
  classId: 'class-1',
  outcome: 'waitlisted',
  entryId: null,
  waitlistEntryId: 'w1',
  waitlistPosition: 1,
  denialReason: null,
  feeCents: 0,
  capacityOverride: false,
  ...over,
});
const unconfirmed = outcome({
  outcome: 'denied',
  waitlistEntryId: null,
  waitlistPosition: null,
  denialReason: WAITLIST_UNCONFIRMED_REASON,
});

const receipt = (entryOutcomes: EntrySubmissionOutcome[]) => (
  <ConfirmationStep
    registrationNumber="REG-001"
    selectedDogs={['dog-1']}
    classSelections={[
      { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
    ]}
    documents={[]}
    paymentMethod="check"
    paymentStatus={PaymentStatus.PENDING}
    entryStatus={EntryStatus.PENDING}
    workflowMode="secretary_new"
    totalFees={30}
    showId="show-1"
    entryOutcomes={entryOutcomes}
  />
);

describe('a receipt with no entries (MYK9-3670)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows no payment method or status', () => {
    render(receipt([outcome({})]));

    expect(screen.queryByText('Payment Summary')).not.toBeInTheDocument();
    expect(screen.queryByText('Payment Method:')).not.toBeInTheDocument();
    expect(panel.mock.lastCall![0]).toMatchObject({ showPayment: false });
  });

  it('keeps the payment summary when an entry was made', () => {
    render(receipt([outcome({ outcome: 'created', entryId: 'e1', feeCents: 3000 })]));

    expect(screen.getByText('Payment Summary')).toBeInTheDocument();
    expect(panel.mock.lastCall![0]).toMatchObject({ showPayment: true });
  });

  it('leaves payment out of the downloaded and copied receipt', () => {
    const data = {
      registrationNumber: 'REG-001',
      showName: 'Fall Trial',
      showClub: 'Club',
      showDate: '10/10/2026',
      showLocation: 'Topeka',
      dogs: [],
      totalFees: 0,
      paymentMethod: 'check',
      paymentStatus: PaymentStatus.PENDING,
      entryStatus: EntryStatus.PENDING,
      generatedAt: 'now',
      showPayment: false,
    };

    for (const text of [generateReceiptHtml(data), generateReceiptText(data)]) {
      expect(text).not.toContain('Payment Status');
      expect(text).not.toContain('Total Fees');
    }
  });

  it('does not say an unconfirmed spot was refused because the class was full', () => {
    render(receipt([unconfirmed]));

    expect(screen.queryByText(/did not have an available waitlist place/)).not.toBeInTheDocument();
    expect(screen.queryByText(/could not be entered/)).not.toBeInTheDocument();
    expect(screen.getByText(/1 waitlist spot could not be confirmed/)).toBeInTheDocument();
    expect(noEntriesAddedMessage([unconfirmed])).toBe(
      'No entries were added. Check the Waitlist tab: a waitlist spot could not be confirmed.'
    );
  });
});
