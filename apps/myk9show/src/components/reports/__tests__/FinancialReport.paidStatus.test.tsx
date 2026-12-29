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
      'Unpaid',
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
