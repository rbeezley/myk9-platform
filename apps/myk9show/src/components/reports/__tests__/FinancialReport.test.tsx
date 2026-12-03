import { render, screen } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportProps } from '@/lib/reports/types';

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
};

describe('FinancialReport', () => {
  it('renders report title', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText(/Financial Report/i)).toBeInTheDocument();
  });

  it('groups entries by exhibitor', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText('Jane Mitchell')).toBeInTheDocument();
    expect(screen.getByText('Bob Smith')).toBeInTheDocument();
  });

  it('shows per-entry gross fee', () => {
    render(<FinancialReport {...baseProps} />);
    const feeCells = screen.getAllByText('$25.00');
    expect(feeCells.length).toBeGreaterThanOrEqual(2);
  });

  it('shows exhibitor net retained subtotal', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText('Jane Mitchell Net Retained: $45.00')).toBeInTheDocument();
  });

  it('shows closeout totals', () => {
    render(<FinancialReport {...baseProps} />);
    expect(screen.getByText('Current Entries')).toBeInTheDocument();
    expect(screen.getByText('Payment Method Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Trial Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Net Retained: $45.00')).toBeInTheDocument();
    expect(screen.getAllByText('$30.00').length).toBeGreaterThanOrEqual(1);
  });

  // MYK9-718: there is no "Waitlisted Entries" variant to ask for. A leftover
  // sortOrder from an old link prints the current entries, never an empty page.
  it('prints the current entries whatever sortOrder it is handed', () => {
    render(<FinancialReport {...baseProps} sortOrder="waitlist" />);
    expect(screen.getByText('Current Entries')).toBeInTheDocument();
    expect(screen.queryByText('Waitlisted Entries')).not.toBeInTheDocument();
    expect(screen.getByText('Buddy')).toBeInTheDocument();
    expect(screen.queryByText('Daisy')).not.toBeInTheDocument();
  });

  it('shows empty state when every entry is excluded', () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={baseProps.entries.filter(e => e.entryStatus === 'withdrawn')}
      />
    );
    expect(screen.getByText(/No entries match/i)).toBeInTheDocument();
  });

  // MYK9-639: the 2026-10-21 controlled replay rendered Status = Pending on
  // every paid move-up while the summary above it said $35 collected. The run
  // is the destination row; the money and its status are the root's.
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
      />
    );

    const row = screen.getByText('Acorn').parentElement!;
    const cells = [...row.querySelectorAll('td')].map(cell => cell.textContent);
    expect(cells[4]).toBe('Paid By Check');
    expect(cells[5]).toBe('Check');
    expect(screen.queryByText('Pending')).not.toBeInTheDocument();
    expect(screen.getByText('Net Retained: $35.00')).toBeInTheDocument();
  });

  it('renders unassigned armbands as an em dash', () => {
    render(
      <FinancialReport
        {...baseProps}
        entries={[
          {
            ...baseProps.entries[0],
            id: 'e-unassigned',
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

  // MYK9-2708: a pulled or withdrawn dog's money is printed, marked, and not counted.
  it('marks a paid pulled entry on its line and explains the count', () => {
    const pulled = {
      ...baseProps.entries[0],
      id: 'pulled',
      callName: 'Ollie',
      entryStatus: 'scratched',
    };
    render(<FinancialReport {...baseProps} entries={[baseProps.entries[1], pulled]} />);
    expect(screen.getByText('Ollie')).toBeInTheDocument();
    expect(screen.getByText(/· Pulled$/)).toBeInTheDocument();
    expect(screen.getByText(/Entry counts include only dogs still entered/)).toBeInTheDocument();
  });

  it('shows no count note when every line is an entry', () => {
    render(<FinancialReport {...baseProps} entries={baseProps.entries.slice(0, 2)} />);
    expect(
      screen.queryByText(/Entry counts include only dogs still entered/)
    ).not.toBeInTheDocument();
  });
});
