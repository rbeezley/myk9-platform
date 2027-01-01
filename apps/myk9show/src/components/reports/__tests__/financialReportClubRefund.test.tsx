/**
 * MYK9-2303: money the club paid back itself after the payout is its own figure. It lowers what the
 * club kept, never what was collected, and never reads as a card refund.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { buildFinancialReportCsvRows } from '../financialReportCsv';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry } from '@/lib/reports/types';
import { formRead, formRow } from './formMoneyFixtures';

function entry(overrides: Partial<ReportEntry> = {}): ReportEntry {
  return {
    id: 'e1',
    armband: '101',
    runOrder: 1,
    callName: 'Buddy',
    breed: 'Lab',
    handler: 'Jane Mitchell',
    registrationNumber: null,
    checkInStatus: null,
    section: null,
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryFee: 40,
    entryStatus: 'accepted',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    trialNumber: '1',
    ...overrides,
  };
}

const paidByCard = {
  payerName: 'Jane Mitchell',
  entryIds: ['e1'],
  owedCents: 4000,
  cardCollectedCents: 4000,
  cardHeldCents: 4000,
};

function renderReport(clubRefundedCents: number) {
  return render(
    <FinancialReport
      showName="Cedar Valley Classic"
      sortOrder="armband"
      entries={[entry({ clubRefundedAmount: clubRefundedCents / 100 })]}
      formMoney={{
        data: formRead([formRow({ ...paidByCard, clubRefundedCents })]),
        isLoading: false,
        isError: false,
      }}
    />
  );
}

describe('a refund the club paid itself, in the Financial Report', () => {
  it('prints beside the line, in the footer, the summary and the breakdown, and lowers the net', () => {
    renderReport(1000);

    expect(screen.getByText('Paid · Refunded by the club $10.00')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Collected \$40\.00 · Refunded \$0\.00 · Refunded by the club \$10\.00 · Outstanding \$0\.00 · Net \$30\.00/
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Refunded by the club' })).toBeInTheDocument();
    const methodRow = screen.getByRole('cell', { name: 'Refunded by the club' }).closest('tr')!;
    expect(within(methodRow).getByText('-$10.00')).toBeInTheDocument();
    expect(screen.getByText('Net Retained: $30.00')).toBeInTheDocument();
  });

  it('prints nothing about it when there is none, or when it was reversed to zero', () => {
    renderReport(0);

    expect(screen.queryByText(/Refunded by the club/)).not.toBeInTheDocument();
    expect(screen.getByText('Net Retained: $40.00')).toBeInTheDocument();
  });

  it('is in the CSV payment status, read from the class that was paid for after a move-up', () => {
    const rows = buildFinancialReportCsvRows(
      [
        entry({ id: 'e0', entryStatus: 'moved', clubRefundedAmount: 12.5 }),
        entry({ movedFromEntryId: 'e0', entryFee: 0, paymentStatus: PaymentStatus.PENDING }),
      ],
      formRead([formRow({ ...paidByCard, entryIds: ['e0', 'e1'], clubRefundedCents: 1250 })]),
      undefined,
      undefined
    );
    expect(rows.map(row => row['Payment Status'])).toEqual(['Paid · Refunded by the club $12.50']);
  });
});
