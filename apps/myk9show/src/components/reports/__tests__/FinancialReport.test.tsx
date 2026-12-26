import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportProps } from '@/lib/reports/types';
import type { FormMoneyRow } from '@/features/financial/formMoney';
import { formRead, formRow } from './formMoneyFixtures';
import { MONEY_LINKS_REFUSED, MONEY_NEEDS_CONNECTION } from '../FinancialReportMoney';
import {
  NO_ENTRY_FORM,
  NOT_ON_SERVER_YET,
  STRIPE_REFUNDS_UNMATCHED,
} from '../financialReportForms';

// Jane's form: $45 owed, paid $45 in CASH at the desk although her entries say check.
const JANE = formRow({
  formId: 'form-jane',
  confirmationNumber: 'A-100',
  payerName: 'Jane Mitchell',
  entryIds: ['e1', 'e2'],
  owedCents: 4500,
  deskPaidCents: 4500,
  deskCashCents: 4500,
});
// Bob's form: $30 owed, $10 paid by check, $20 outstanding, trial 2.
const BOB = formRow({
  formId: 'form-bob',
  confirmationNumber: 'A-200',
  payerName: 'Bob Smith',
  entryIds: ['e3', 'e4'],
  owedCents: 3000,
  deskPaidCents: 1000,
  deskCheckCents: 1000,
  outstandingCents: 2000,
});

function withMoney(rows: FormMoneyRow[]): Pick<ReportProps, 'formMoney'> {
  return { formMoney: { data: formRead(rows), isLoading: false, isError: false } };
}

const baseProps: ReportProps = {
  showName: 'Spring Scent Trial 2026',
  organization: 'AKC',
  sortOrder: 'current',
  entries: [
    {
      id: 'e1',
      armband: '101',
      runOrder: 1,
      callName: 'Buddy',
      breed: 'Lab',
      handler: 'Jane Mitchell',
      payerId: 'jane',
      payerName: 'Jane Mitchell',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      entryFee: 25,
      entryStatus: 'accepted',
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentMethod: 'check',
      trialNumber: '1',
    },
    {
      id: 'e2',
      armband: '102',
      runOrder: 2,
      callName: 'Rex',
      breed: 'Beagle',
      handler: 'Jane Mitchell',
      payerId: 'jane',
      payerName: 'Jane Mitchell',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      entryFee: 25,
      discountAmount: 5,
      entryStatus: 'accepted',
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentMethod: 'check',
      trialNumber: '1',
    },
    {
      id: 'e3',
      armband: '103',
      runOrder: 3,
      callName: 'Max',
      breed: 'GSD',
      handler: 'Bob Smith',
      payerId: 'bob',
      payerName: 'Bob Smith',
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
      paymentStatus: PaymentStatus.PENDING,
      trialNumber: '2',
    },
    {
      id: 'e4',
      armband: '104',
      runOrder: 4,
      callName: 'Daisy',
      breed: 'Poodle',
      handler: 'Carlos',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      entryFee: 25,
      entryStatus: 'withdrawn',
      paymentStatus: PaymentStatus.PENDING,
      trialNumber: '2',
    },
  ],
  ...withMoney([JANE, BOB]),
};

describe('FinancialReport', () => {
  it('renders report title', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText(/Financial Report/i)).toBeInTheDocument();
  });

  it('prints one section per entry form, headed by its person and confirmation number', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText('Jane Mitchell · Confirmation number A-100')).toBeInTheDocument();
    expect(screen.getByText('Bob Smith · Confirmation number A-200')).toBeInTheDocument();
  });

  it('shows per-entry gross fee', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getAllByText('$25.00').length).toBeGreaterThanOrEqual(2);
  });

  // MYK9-2710 decision 1: the money is the form's, under its lines, never per dog.
  it("prints the form's money in its footer, from the ledger and not the entries", () => {
    render(<FinancialReport {...baseProps} />);
    expect(
      screen.getByText(
        /^Jane Mitchell: Collected \$45\.00 · Refunded \$0\.00 · Outstanding \$0\.00 · Net \$45\.00/
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Cash $45.00')).toBeInTheDocument();
    const lineHeaders = [...screen.getByText('Buddy').closest('table')!.querySelectorAll('th')].map(
      cell => cell.textContent
    );
    expect(lineHeaders).toEqual([
      'Dog',
      'Armband',
      'Trial',
      'Class',
      'Status',
      'Gross',
      'Discount',
    ]);
  });

  it('reads the method breakdown from the ledger: cash paid against entries that say check', () => {
    render(<FinancialReport {...baseProps} />);
    const table = screen.getByText('Payment Method Breakdown').nextElementSibling as HTMLElement;
    const rows = [...table.querySelectorAll('tbody tr')].map(row =>
      [...row.querySelectorAll('td')].map(cell => cell.textContent)
    );
    expect(rows).toEqual([
      ['Cash', '1', '$45.00'],
      ['Check', '1', '$10.00'],
    ]);
  });

  it('sums the summary from the forms: partial payment leaves the balance outstanding', () => {
    render(<FinancialReport {...baseProps} />);
    const cells = [...document.querySelectorAll('.report-table')[0].querySelectorAll('td')].map(
      cell => cell.textContent
    );
    // Entries, Gross, Discounts, Free, Collected, Refunded, Outstanding, Net
    expect(cells).toEqual([
      '3',
      '$105.00',
      '$5.00',
      '$0.00',
      '$55.00',
      '$0.00',
      '$20.00',
      '$55.00',
    ]);
    expect(screen.getByText('Net Retained: $55.00')).toBeInTheDocument();
  });

  // Codex 4869 r1: a real cross-trial form, one entry in each trial.
  it('prints a form with entries in two trials once, with both lines and no trial breakdown', () => {
    const span = formRow({
      formId: 'form-span',
      payerName: 'Cara Evans',
      entryIds: ['s1', 's2'],
      owedCents: 6000,
      deskPaidCents: 6000,
      deskCheckCents: 6000,
    });
    const s1 = { ...baseProps.entries[0], id: 's1', callName: 'Scout', trialNumber: '1' };
    const s2 = { ...baseProps.entries[0], id: 's2', callName: 'Scout2', trialNumber: '2' };
    render(
      <FinancialReport
        {...baseProps}
        entries={[...baseProps.entries, s1, s2]}
        {...withMoney([JANE, BOB, span])}
      />
    );
    expect(screen.queryByText('Trial Breakdown')).not.toBeInTheDocument();
    const footers = screen.getAllByText(/^Cara Evans: Collected \$60\.00/);
    expect(footers).toHaveLength(1);
    const group = footers[0]!.closest('.catalog-exhibitor-group') as HTMLElement;
    expect(within(group).getByText('Scout')).toBeInTheDocument();
    expect(within(group).getByText('Scout2')).toBeInTheDocument();
  });

  it('prints a form that holds money with no line in scope', () => {
    const empty = formRow({ formId: 'form-x', payerName: 'Dee Fox', deskPaidCents: 6000 });
    render(<FinancialReport {...baseProps} {...withMoney([JANE, BOB, empty])} />);
    expect(screen.getByText(/^Dee Fox: Collected \$60\.00/)).toBeInTheDocument();
  });

  // Codex 4869 r1: the report renders on a show whose last entry was deleted.
  it('prints the forms and their money with no live entries', () => {
    render(<FinancialReport {...baseProps} entries={[]} {...withMoney([JANE])} />);
    expect(screen.getByText(/^Jane Mitchell: Collected \$45\.00/)).toBeInTheDocument();
    expect(screen.getByText('Net Retained: $45.00')).toBeInTheDocument();
  });

  // Codex 4869 r1: a form's method detail uses the show breakdown's buckets, so it adds up.
  it("puts a Stripe refund the entries do not carry in the form's method detail", () => {
    const card = formRow({
      formId: 'form-card',
      payerName: 'Eve Card',
      entryIds: ['e1'],
      owedCents: 3000,
      cardCollectedCents: 3000,
      cardOrderRefundedCents: 500,
    });
    render(<FinancialReport {...baseProps} {...withMoney([card])} />);
    const footer = screen.getByText(/^Eve Card: Collected \$30\.00/);
    expect(footer).toHaveTextContent('Net $25.00');
    expect(footer).toHaveTextContent(
      /Online \$30\.00 · Refunded in Stripe, not matched to an entry -\$5\.00/
    );
  });

  // Codex 4869 r1: the server's count says money was left out, even with no line to print.
  it('says a formless entry with no line was left out, in the empty state too', () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={[]}
        formMoney={{
          data: { ...formRead([]), formlessEntryIds: ['gone'] },
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(screen.getByText(/1 entry has no entry form/)).toHaveTextContent(
      'It is not printed in this report.'
    );
    expect(screen.getByText('No entries match the selected filter.')).toBeInTheDocument();
  });

  it('says how many formless entries are listed when some have no line', () => {
    const loose = { ...baseProps.entries[0], id: 'loose', callName: 'Loose' };
    render(
      <FinancialReport
        {...baseProps}
        entries={[loose]}
        formMoney={{
          data: { ...formRead([]), formlessEntryIds: ['loose', 'gone'] },
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(screen.getByText(/2 entries have no entry form/)).toHaveTextContent(
      `1 of them is listed under “${NO_ENTRY_FORM}”; the other 1 is not printed in this report.`
    );
  });

  // Codex 4869 r2: the line never names a method the ledger may contradict. Jane's entries say
  // check, her form was paid cash: the line says Paid, the footer says Cash.
  it('prints a method-neutral status on dog lines and the method only in the footer', () => {
    render(<FinancialReport {...baseProps} />);
    const cells = [...screen.getByText('Buddy').parentElement!.querySelectorAll('td')].map(
      cell => cell.textContent
    );
    expect(cells[4]).toBe('Paid');
    expect(screen.queryByText(/Paid By Check/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Jane Mitchell: Collected \$45\.00/)).toHaveTextContent('Cash $45.00');
  });

  // MYK9-2708, restored after Codex 4869 r1: a pull prints as Pulled.
  it('marks a paid pulled entry Pulled on its line', () => {
    const pulled = {
      ...baseProps.entries[0],
      id: 'pulled',
      callName: 'Ollie',
      entryStatus: 'scratched',
    };
    const form = formRow({
      formId: 'form-ollie',
      payerName: 'Ollie Owner',
      entryIds: ['pulled'],
      deskPaidCents: 3000,
      deskCashCents: 3000,
    });
    render(<FinancialReport {...baseProps} entries={[pulled]} {...withMoney([form])} />);
    expect(screen.getByText('Ollie')).toBeInTheDocument();
    expect(screen.getByText(/· Pulled$/)).toBeInTheDocument();
  });

  // Owner decision 5: never $0 for money that was not read.
  it('says the money needs a connection when the read failed, and prints no money', () => {
    render(
      <FinancialReport
        {...baseProps}
        formMoney={{ data: formRead([]), isLoading: false, isError: true }}
      />
    );
    expect(screen.getByText(MONEY_NEEDS_CONNECTION)).toBeInTheDocument();
    expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText('Buddy')).not.toBeInTheDocument();
  });

  it('says why when the read refused a link it cannot trust, and prints no money', () => {
    render(
      <FinancialReport
        {...baseProps}
        formMoney={{ data: formRead([]), isLoading: false, isError: true, refused: true }}
      />
    );
    expect(screen.getByText(MONEY_LINKS_REFUSED)).toBeInTheDocument();
    expect(screen.queryByText(MONEY_NEEDS_CONNECTION)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument();
  });

  it('says the money needs a connection when no read was supplied', () => {
    render(<FinancialReport {...baseProps} formMoney={undefined} />);
    expect(screen.getByText(MONEY_NEEDS_CONNECTION)).toBeInTheDocument();
  });

  it('says it is loading while the read is in flight', () => {
    render(
      <FinancialReport
        {...baseProps}
        formMoney={{ data: formRead([]), isLoading: true, isError: false }}
      />
    );
    expect(screen.getByText('Loading money totals...')).toBeInTheDocument();
    expect(screen.queryByText(MONEY_NEEDS_CONNECTION)).not.toBeInTheDocument();
  });

  it('lists entries the read does not have yet in their own section, with no money', () => {
    render(<FinancialReport {...baseProps} {...withMoney([BOB])} />);
    expect(screen.getByText(NOT_ON_SERVER_YET)).toBeInTheDocument();
    expect(screen.getByText('Buddy')).toBeInTheDocument();
    expect(screen.queryByText(/^Jane Mitchell: Collected/)).not.toBeInTheDocument();
  });

  it('prints Stripe refunds no entry form owns under their own heading, and counts them', () => {
    const unmatched = formRow({
      formId: null,
      cardOrderRefundedCents: 500,
    });
    render(<FinancialReport {...baseProps} {...withMoney([JANE, BOB, unmatched])} />);
    expect(screen.getByText(STRIPE_REFUNDS_UNMATCHED)).toBeInTheDocument();
    expect(screen.getByText('Net Retained: $50.00')).toBeInTheDocument();
  });

  it('names old entries with no entry form apart, and says their money is not included', () => {
    render(
      <FinancialReport
        {...baseProps}
        formMoney={{
          data: formRead([BOB], { formlessEntryIds: ['e1'] }),
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(screen.getByText(NO_ENTRY_FORM)).toBeInTheDocument();
    expect(screen.getByText(/1 entry has no entry form/)).toBeInTheDocument();
    // Buddy (e1) sits under that heading, not under "not sent yet".
    expect(screen.getByText('Buddy').closest('.catalog-exhibitor-group')).toHaveTextContent(
      NO_ENTRY_FORM
    );
  });

  it('says a service-fee refund is not in the totals, and leaves the totals alone', () => {
    render(
      <FinancialReport
        {...baseProps}
        formMoney={{
          data: formRead([JANE, BOB], { serviceFeeRefundedCents: 200 }),
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(screen.getByText(/Stripe also refunded \$2\.00 of service fees/)).toBeInTheDocument();
    expect(screen.getByText('Net Retained: $55.00')).toBeInTheDocument();
  });

  // MYK9-718: there is no "Waitlisted Entries" variant to ask for. A leftover
  // sortOrder from an old link prints the current entries, never an empty page.
  it('prints the current entries whatever sortOrder it is handed', () => {
    render(<FinancialReport {...baseProps} sortOrder="waitlist" />);
    expect(screen.getByText('Current Entries')).toBeInTheDocument();
    expect(screen.queryByText('Waitlisted Entries')).not.toBeInTheDocument();
    expect(screen.getByText('Buddy')).toBeInTheDocument();
  });

  it('shows empty state when no form holds money and every entry is excluded', () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={baseProps.entries.filter(e => e.entryStatus === 'withdrawn')}
        {...withMoney([formRow({ formId: 'empty', entryIds: ['e4'] })])}
      />
    );
    expect(screen.getByText(/No entries match/i)).toBeInTheDocument();
  });

  // MYK9-639: the run is the destination row; its fee and status are the root's.
  it("prints the root's status on a moved-up run, never the destination's own pending", () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={[
          {
            ...baseProps.entries[0],
            id: 'source-moved',
            entryStatus: 'moved',
            entryFee: 35,
            paymentStatus: PaymentStatus.PAID_BY_CHECK,
            paymentMethod: 'check',
          },
          {
            ...baseProps.entries[0],
            id: 'destination',
            callName: 'Acorn',
            entryStatus: 'confirmed',
            entryFee: 0,
            paymentStatus: PaymentStatus.PENDING,
            paymentMethod: undefined,
            movedFromEntryId: 'source-moved',
          },
        ]}
        {...withMoney([
          formRow({
            formId: 'form-acorn',
            payerName: 'Jane Mitchell',
            entryIds: ['source-moved', 'destination'],
            deskPaidCents: 3500,
            deskCheckCents: 3500,
          }),
        ])}
      />
    );

    const row = screen.getByText('Acorn').parentElement!;
    const cells = [...row.querySelectorAll('td')].map(cell => cell.textContent);
    expect(cells[4]).toBe('Paid');
    expect(cells[5]).toBe('$35.00');
    expect(screen.queryByText('Unpaid')).not.toBeInTheDocument();
    expect(screen.getByText('Net Retained: $35.00')).toBeInTheDocument();
  });

  it('renders unassigned armbands as an em dash', () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={[
          {
            ...baseProps.entries[0],
            id: 'e1',
            armband: '0',
            callName: 'NoArm',
            handler: 'Unassigned Handler',
          },
        ]}
      />
    );

    const noArmCell = screen.getByText('NoArm');
    expect(noArmCell.parentElement?.querySelectorAll('td')[1]).toHaveTextContent('—');
  });

  it("titles a UKC show with UKC's own sport name", () => {
    render(<FinancialReport {...baseProps} organization="UKC" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'UKC Nosework Financial Report'
    );
  });

  it('titles an ASCA show Scent Detection and falls back to Scent Work with no organization', () => {
    const { unmount } = render(<FinancialReport {...baseProps} organization="ASCA" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'ASCA Scent Detection Financial Report'
    );
    unmount();
    render(<FinancialReport {...baseProps} organization="" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /^Scent Work Financial Report$/
    );
  });

  // MYK9-2708 / 2710: a withdrawn dog prints when its form holds money, marked and not counted.
  it('prints a withdrawn dog on a form that holds money, and explains the count', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText('Daisy')).toBeInTheDocument();
    expect(screen.getByText(/· Withdrawn$/)).toBeInTheDocument();
    expect(screen.getByText(/Entry counts include only dogs still entered/)).toBeInTheDocument();
  });

  it('leaves a withdrawn dog off when its form holds no money', () => {
    render(
      <FinancialReport
        {...baseProps}
        {...withMoney([
          JANE,
          formRow({ formId: 'form-bob', payerName: 'Bob Smith', entryIds: ['e3', 'e4'] }),
        ])}
      />
    );
    expect(screen.queryByText('Daisy')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Entry counts include only dogs still entered/)
    ).not.toBeInTheDocument();
  });

  // MYK9-2480: cash and checks saved on this device are not in the server's totals, and the
  // paper says so, in every state of the money read.
  describe('payments saved on this device', () => {
    const tally = { status: 'ready', waiting: 1, needsAction: 1, amount: 45, others: 1 } as const;

    it('prints how many and how much the totals may not include, without changing them', () => {
      render(
        <FinancialReport {...baseProps} {...withMoney([JANE, BOB])} deskPaymentsOnDevice={tally} />
      );
      expect(screen.getByTestId('report-desk-payments')).toHaveTextContent(
        '2 cash or check payments ($45.00) saved on this device are not confirmed yet, so these totals may not include them. 1 more, saved on this device by another account, is not confirmed either. Do not add them by hand: Close the show lists them until they are confirmed.'
      );
    });

    it('prints it when the money could not be read too', () => {
      render(
        <FinancialReport
          {...baseProps}
          formMoney={{ data: formRead([]), isLoading: false, isError: true }}
          deskPaymentsOnDevice={{ status: 'unknown' }}
        />
      );
      expect(screen.getByTestId('report-desk-payments')).toHaveTextContent(
        'Payments saved on this device could not be read'
      );
    });

    it('prints nothing when none are saved', () => {
      render(
        <FinancialReport
          {...baseProps}
          {...withMoney([JANE])}
          deskPaymentsOnDevice={{
            status: 'ready',
            waiting: 0,
            needsAction: 0,
            amount: 0,
            others: 0,
          }}
        />
      );
      expect(screen.queryByTestId('report-desk-payments')).toBeNull();
    });
  });
});
