import ReactDOMServer from 'react-dom/server';
import { render } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { formRead, formRow } from './formMoneyFixtures';

// MYK9-3731: entries and forms store a card payment as plain `paid`, and the dog lines printed
// it as Unpaid under a form whose footer said the money was in.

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
    entryStatus: 'confirmed',
    paymentStatus: 'paid',
    enrollmentPaymentStatus: 'paid',
    paymentMethod: 'online',
    cardPaid: true,
    className: 'Container Novice A',
    trialId: 't1',
    trialName: 'Trial 1',
    trialNumber: '1',
    ...overrides,
  };
}

function props(entries: ReportEntry[]): ReportProps {
  const total = entries.length * 3000;
  const form = formRow({
    formId: 'form-ann',
    payerName: 'Ann Lee',
    entryIds: entries.map(e => e.id),
    owedCents: total,
    cardCollectedCents: total,
    cardHeldCents: total,
  });
  return {
    showName: 'Spring Scent Trial',
    organization: 'AKC',
    sortOrder: 'current',
    entries,
    formMoney: { data: formRead([form]), isLoading: false, isError: false },
  };
}

/** Each dog line's [Dog, Status]. */
function lineStatuses(root: ParentNode): Array<[string, string]> {
  const table = [...root.querySelectorAll('table')].find(
    candidate => candidate.querySelector('th')?.textContent === 'Dog'
  )!;
  return [...table.querySelectorAll('tbody tr')].map(row => {
    const cells = [...row.querySelectorAll('td')].map(cell => cell.textContent ?? '');
    return [cells[0]!, cells[4]!];
  });
}

/** The print window and the PDF get this static markup, never the preview's DOM. */
function printed(entries: ReportEntry[]): ParentNode {
  const page = document.createElement('div');
  page.innerHTML = ReactDOMServer.renderToStaticMarkup(<FinancialReport {...props(entries)} />);
  return page;
}

const statusOf = (overrides: Partial<ReportEntry>): string => {
  const { container, unmount } = render(<FinancialReport {...props([entry(overrides)])} />);
  const status = lineStatuses(container)[0]![1];
  unmount();
  return status;
};

describe('FinancialReport dog line status (MYK9-3731)', () => {
  // The issue's form: nine $30 lines on one $270 online payment, one run pulled, none refunded.
  const nine = Array.from({ length: 9 }, (_, i) =>
    entry({
      id: `e${i}`,
      callName: `Dog ${i}`,
      entryStatus: i === 8 ? 'scratched' : 'confirmed',
    })
  );
  const expected = nine.map((e, i) => [e.callName, i === 8 ? 'Paid · Pulled' : 'Paid']);

  it('reads Paid on every line of a fully paid online form, in the preview', () => {
    const { container } = render(<FinancialReport {...props(nine)} />);
    expect(lineStatuses(container)).toEqual(expected);
    expect(container).toHaveTextContent(
      'Collected $270.00 · Refunded $0.00 · Outstanding $0.00 · Net $270.00'
    );
  });

  it('reads the same on the printed page', () => {
    expect(lineStatuses(printed(nine))).toEqual(expected);
  });

  it('prints each status in its own words on a mixed form', () => {
    const mixed = [
      entry({ id: 'a', callName: 'Paid' }),
      entry({ id: 'b', callName: 'Owes', paymentStatus: PaymentStatus.PENDING, cardPaid: false }),
      entry({ id: 'c', callName: 'Free', paymentStatus: PaymentStatus.WAIVED, cardPaid: false }),
      entry({ id: 'd', callName: 'Back', paymentStatus: 'refunded', cardPaid: false }),
    ];
    const { container } = render(<FinancialReport {...props(mixed)} />);
    expect(lineStatuses(container)).toEqual([
      ['Paid', 'Paid'],
      ['Owes', 'Unpaid'],
      ['Free', 'Free'],
      ['Back', 'Refunded'],
    ]);
  });

  it.each<[string, Partial<ReportEntry>, string]>([
    ['paid with no form status', { enrollmentPaymentStatus: undefined }, 'Paid'],
    [
      'paid by card while a sibling owes',
      { enrollmentPaymentStatus: PaymentStatus.PENDING },
      'Paid',
    ],
    [
      'desk paid on a form reopened to pending',
      { cardPaid: false, enrollmentPaymentStatus: PaymentStatus.PENDING },
      'Paid',
    ],
    [
      'paid entry on a partly refunded form',
      { cardPaid: false, enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND },
      'Paid',
    ],
    [
      'refunded entry on a partly refunded form',
      {
        cardPaid: false,
        paymentStatus: 'refunded',
        enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND,
      },
      'Refunded',
    ],
  ])('%s', (_name, overrides, status) => {
    expect(statusOf(overrides)).toBe(status);
  });
});

// MYK9-3824: desk money is kept on the entry form, not per class. A class the form's check paid
// in full keeps its own `paid` when a later class reopens the form, and the form's `pending` must
// not print it as Unpaid. An open class on a form holding desk money reads "Form owes": after a
// part payment the server marks every desk class open, so which classes the money paid is unknown.
describe('FinancialReport lines on a form that still owes (MYK9-3824)', () => {
  const desk = (o: Partial<ReportEntry>) =>
    entry({
      paymentMethod: 'check',
      cardPaid: false,
      enrollmentPaymentStatus: PaymentStatus.PENDING,
      ...o,
    });

  // The issue's form: $120 check for Bravo's four classes, Scout one card class, one card class
  // refunded, one class still owed.
  const issueForm = [
    desk({ id: 'a', callName: 'Bravo', className: 'Container Novice A' }),
    desk({ id: 'b', callName: 'Bravo', className: 'Interior Novice A' }),
    desk({ id: 'c', callName: 'Bravo', className: 'Exterior Novice A' }),
    desk({ id: 'd', callName: 'Bravo', className: 'Buried Novice A' }),
    desk({ id: 'e', callName: 'Scout', paymentMethod: 'online', cardPaid: true }),
    desk({ id: 'f', callName: 'Scout', paymentStatus: 'refunded', paymentMethod: 'online' }),
    desk({
      id: 'g',
      callName: 'Scout',
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: undefined,
    }),
  ];
  const issueRow = formRow({
    formId: 'form-ann',
    payerName: 'Ann Lee',
    paymentStatus: PaymentStatus.PENDING,
    entryIds: issueForm.map(e => e.id),
    owedCents: 18000,
    deskPaidCents: 12000,
    deskCheckCents: 12000,
    cardCollectedCents: 6000,
    cardRefundedCents: 3000,
    cardHeldCents: 3000,
    outstandingCents: 3000,
  });
  const withRow = (entries: ReportEntry[], row = issueRow): ReportProps => ({
    ...props(entries),
    formMoney: { data: formRead([row]), isLoading: false, isError: false },
  });
  const expected = [
    ['Bravo', 'Paid'],
    ['Bravo', 'Paid'],
    ['Bravo', 'Paid'],
    ['Bravo', 'Paid'],
    ['Scout', 'Paid'],
    ['Scout', 'Refunded'],
    ['Scout', 'Form owes'],
  ];

  it('reads the check-paid classes as Paid and the open one as Form owes, in the preview', () => {
    const { container } = render(<FinancialReport {...withRow(issueForm)} />);
    expect(lineStatuses(container)).toEqual(expected);
    expect(container).toHaveTextContent(
      'Collected $180.00 · Refunded $30.00 · Outstanding $30.00 · Net $150.00'
    );
  });

  it('reads the same on the printed page', () => {
    const page = document.createElement('div');
    page.innerHTML = ReactDOMServer.renderToStaticMarkup(
      <FinancialReport {...withRow(issueForm)} />
    );
    expect(lineStatuses(page)).toEqual(expected);
  });

  it('reads Form owes on every desk class after a part payment reopened them all', () => {
    const reopened = [
      desk({ id: 'a', paymentStatus: PaymentStatus.PENDING }),
      desk({ id: 'b', paymentStatus: PaymentStatus.PENDING }),
    ];
    const row = formRow({
      formId: 'form-ann',
      paymentStatus: PaymentStatus.PENDING,
      entryIds: ['a', 'b'],
      owedCents: 6000,
      deskPaidCents: 4000,
      deskCheckCents: 4000,
      outstandingCents: 2000,
    });
    const { container } = render(<FinancialReport {...withRow(reopened, row)} />);
    expect(lineStatuses(container)).toEqual([
      ['Bravo', 'Form owes'],
      ['Bravo', 'Form owes'],
    ]);
  });

  it.each<[string, string, Parameters<typeof formRow>[0]]>([
    ['no money in yet', 'Unpaid', {}],
    [
      'only card money for other classes',
      'Unpaid',
      { cardCollectedCents: 3000, cardHeldCents: 3000 },
    ],
    ['desk money all handed back', 'Unpaid', { deskPaidCents: 3000, deskRefundedCents: 3000 }],
    // The read gives a paid_online form nothing outstanding; the line must not say it owes.
    [
      'marked paid online, amount not recorded',
      'Unpaid',
      { paymentStatus: 'paid_online', markedPaidOnline: true, outstandingCents: 0 },
    ],
    // A footer with nothing outstanding never sits beside "Form owes".
    [
      'desk money in and nothing outstanding',
      'Unpaid',
      { deskPaidCents: 3000, outstandingCents: 0 },
    ],
  ])('an open class on a form with %s reads %s', (_name, status, money) => {
    const row = formRow({
      formId: 'form-ann',
      paymentStatus: PaymentStatus.PENDING,
      entryIds: ['g'],
      owedCents: 3000,
      outstandingCents: 3000,
      ...money,
    });
    const owed = desk({ id: 'g', paymentStatus: PaymentStatus.PENDING, paymentMethod: undefined });
    const { container } = render(<FinancialReport {...withRow([owed], row)} />);
    expect(lineStatuses(container)).toEqual([['Bravo', status]]);
  });

  it('keeps Unknown when the form did not load', () => {
    const owed = desk({
      id: 'g',
      paymentStatus: PaymentStatus.PENDING,
      enrollmentReadFailed: true,
    });
    const { container } = render(<FinancialReport {...withRow([owed])} />);
    expect(lineStatuses(container)[0]![1]).toBe('Unknown');
  });
});
