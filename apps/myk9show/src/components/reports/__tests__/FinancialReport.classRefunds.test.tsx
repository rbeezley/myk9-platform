import { render, screen } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { formRead, formRow } from './formMoneyFixtures';

// MYK9-2828: a one-class desk refund names its class in the form's footer.

function entry(overrides: Partial<ReportEntry>): ReportEntry {
  return {
    id: 'e',
    armband: '101',
    runOrder: 1,
    callName: 'Bravo',
    breed: 'Lab',
    handler: 'Ann Lee',
    payerId: 'ann',
    payerName: 'Ann Lee',
    registrationNumber: null,
    checkInStatus: null,
    section: null,
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryFee: 30,
    entryStatus: 'accepted',
    paymentStatus: PaymentStatus.PAID_BY_CHECK,
    className: 'Container Novice A',
    trialId: 't1',
    trialName: 'Trial 1',
    trialNumber: '1',
    ...overrides,
  };
}

const REFUNDED = entry({
  id: 'refunded',
  entryStatus: 'scratched',
  paymentStatus: PaymentStatus.REFUNDED,
});
const SIBLING = entry({ id: 'sibling', className: 'Interior Novice A' });

const FORM = formRow({
  formId: 'form-ann',
  payerName: 'Ann Lee',
  entryIds: ['refunded', 'sibling'],
  owedCents: 3000,
  deskPaidCents: 6000,
  deskRefundedCents: 3000,
  deskCheckCents: 3000,
});

function props(entries: ReportEntry[], classRefundEntryIds: string[]): ReportProps {
  return {
    showName: 'Spring Scent Trial',
    organization: 'AKC',
    sortOrder: 'current',
    entries,
    formMoney: {
      data: formRead([FORM], { classRefundEntryIds }),
      isLoading: false,
      isError: false,
    },
  };
}

describe('FinancialReport class refunds (MYK9-2828)', () => {
  it("names the dog and class a desk refund was for, under the form's money", () => {
    render(<FinancialReport {...props([REFUNDED, SIBLING], ['refunded'])} />);
    expect(screen.getByText('Refund: Bravo, Container Novice A')).toBeInTheDocument();
    expect(screen.queryByText(/Refund: Bravo, Interior Novice A/)).not.toBeInTheDocument();
  });

  it('names nothing for a form-wide refund, which no ledger row ties to a class', () => {
    render(<FinancialReport {...props([REFUNDED, SIBLING], [])} />);
    expect(screen.queryByText(/^Refund: /)).not.toBeInTheDocument();
  });

  it('drops the label once "Payment Due" reopens the class (plan rule 3)', () => {
    const reopened = { ...REFUNDED, paymentStatus: PaymentStatus.PENDING };
    render(<FinancialReport {...props([reopened, SIBLING], ['refunded'])} />);
    expect(screen.queryByText(/^Refund: /)).not.toBeInTheDocument();
  });

  it('names the trial when the form spans two trials', () => {
    const otherTrial = { ...SIBLING, trialId: 't2', trialName: 'Trial 2', trialNumber: '2' };
    render(<FinancialReport {...props([REFUNDED, otherTrial], ['refunded'])} />);
    expect(screen.getByText('Refund: Bravo, Container Novice A (Trial 1)')).toBeInTheDocument();
  });
});
