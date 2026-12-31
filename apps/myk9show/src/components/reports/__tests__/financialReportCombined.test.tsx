import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport, REFUNDS_WAITING_NOT_LOADED } from '../FinancialReport';
import { buildFinancialReportCsvRows } from '../financialReportCsv';
import { formRead, formRow } from './formMoneyFixtures';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import type { RefundsWaiting } from '@/features/waiting-for-you/refundsToDecide';

// MYK9-3831: one money report. Two trials with a discount, a free entry, a moved-up dog and a
// paid dog withdrawn for a judge change.
function entry(overrides: Partial<ReportEntry> & Pick<ReportEntry, 'id' | 'callName'>) {
  return {
    armband: '101',
    runOrder: 1,
    breed: 'Lab',
    handler: 'Hal Jones',
    ownerName: 'Gina Jones',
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
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    paymentMethod: 'cash',
    trialId: 't1',
    trialNumber: '1',
    trialDate: '2026-04-12',
    classElement: 'Buried',
    classLevel: 'Novice',
    ...overrides,
  } satisfies ReportEntry;
}

const entries: ReportEntry[] = [
  entry({ id: 'discounted', callName: 'Tucker', discountAmount: 5 }),
  entry({
    id: 'free',
    callName: 'Fern',
    comped: true,
    compedReason: 'Judge, own dog',
    paymentStatus: PaymentStatus.WAIVED,
  }),
  entry({ id: 'source', callName: 'Moose', entryStatus: 'moved', entryFee: 35 }),
  entry({
    id: 'moved-up',
    callName: 'Moose',
    movedFromEntryId: 'source',
    entryFee: 0,
    paymentStatus: PaymentStatus.PENDING,
    trialId: 't2',
    trialNumber: '2',
    trialDate: '2026-04-13',
  }),
  entry({
    id: 'withdrawn',
    callName: 'PayPal',
    entryStatus: 'withdrawn',
    trialId: 't2',
    trialNumber: '2',
    trialDate: '2026-04-13',
  }),
];

const read = formRead([
  formRow({
    formId: 'f1',
    payerName: 'Gina Jones',
    entryIds: ['discounted', 'free', 'source', 'moved-up', 'withdrawn'],
    deskPaidCents: 9000,
    deskCashCents: 9000,
  }),
]);

const waiting: RefundsWaiting = {
  byEntryId: new Map([['withdrawn', { reasonCode: 'judge_change' }]]),
  unknown: 0,
};

const trial = (id: string, trialNumber: string, date: string) => ({
  id,
  trialNumber,
  date,
  name: '',
  registryId: 'AKC' as const,
});

function renderReport(refundsWaiting: ReportProps['refundsWaiting']) {
  return render(
    <FinancialReport
      showName="Show"
      organization="AKC"
      sortOrder="current"
      entries={entries}
      allTrials={[trial('t1', '1', '2026-04-12'), trial('t2', '2', '2026-04-13')]}
      formMoney={{ data: read, isLoading: false, isError: false }}
      {...(refundsWaiting ? { refundsWaiting } : {})}
    />
  );
}

/** The cells of each row of the table holding this column header. */
function rowsUnder(header: string): string[][] {
  const table = screen.getAllByRole('columnheader', { name: header })[0]!.closest('table')!;
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map(row =>
      within(row)
        .getAllByRole('cell')
        .map(cell => cell.textContent ?? '')
    );
}

describe('Financial Report: fees by trial', () => {
  it('splits fees by trial with totals equal to the report summary', () => {
    renderReport(undefined);

    const rows = rowsUnder('Trial');
    const total = rows.find(cells => cells[0] === 'Total')!;
    // Entries, gross, discounts and free: the first four columns of the summary.
    expect(total.slice(1)).toEqual(rowsUnder('Net Retained')[0]!.slice(0, 4));
    expect(total.slice(1)).toEqual(['3', '$125.00', '$5.00', '$30.00']);
    expect(rows.map(cells => cells.slice(1))).toEqual([
      ['2', '$60.00', '$5.00', '$30.00'],
      // Moose's run, at the fee paid, and PayPal's fee; the withdrawn dog is not an entry.
      ['1', '$65.00', '$0.00', '$0.00'],
      ['3', '$125.00', '$5.00', '$30.00'],
    ]);
  });
});

describe('Financial Report: refunds waiting for a decision', () => {
  it('shows the amount beside Net Retained without taking it from the total', () => {
    renderReport({ data: waiting, isLoading: false, isError: false });

    const summary = rowsUnder('Net Retained')[0]!;
    expect(summary.slice(-2)).toEqual(['$90.00', '$30.00']);
    expect(
      screen.getByText('Paid · Withdrawn: Judge change · Refund waiting for a decision')
    ).toBeInTheDocument();
  });

  it('says nothing when none is waiting', () => {
    renderReport({ data: { byEntryId: new Map(), unknown: 0 }, isLoading: false, isError: false });

    expect(screen.queryByText(/Refunds? waiting/)).not.toBeInTheDocument();
  });

  it('says the decisions did not load rather than showing none', () => {
    renderReport({ data: { byEntryId: new Map(), unknown: 0 }, isLoading: false, isError: true });

    expect(screen.getByText(REFUNDS_WAITING_NOT_LOADED)).toBeInTheDocument();
  });
});

describe('Financial Report CSV', () => {
  it('lists the dogs the report prints, with trial, status and the money root', () => {
    const rows = buildFinancialReportCsvRows(entries, read, waiting, [
      trial('t1', '1', '2026-04-12'),
      trial('t2', '2', '2026-04-13'),
    ]);

    expect(rows.map(row => [row.Dog, row.Trial, row['Entry Fee'], row['Payment Status']])).toEqual([
      ['Tucker', expect.stringContaining('1 · '), '30.00', 'Paid'],
      ['Fern', expect.stringContaining('1 · '), '30.00', 'Free'],
      // The moved-up run carries the fee and status of the entry that was paid.
      ['Moose', expect.stringContaining('2 · '), '35.00', 'Paid'],
      [
        'PayPal',
        expect.stringContaining('2 · '),
        '30.00',
        'Paid · Withdrawn: Judge change · Refund waiting for a decision',
      ],
    ]);
    expect(rows[1]).toMatchObject({
      Owner: 'Gina Jones',
      'Free entry': 'Yes',
      'Free entry reason': 'Judge, own dog',
    });
  });
});
