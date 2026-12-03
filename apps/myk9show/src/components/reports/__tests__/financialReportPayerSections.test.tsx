import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { calculateFinancialReportTotals } from '../financialReportTotals';
import { groupFinancialLinesByPayer } from '../financialReportSections';
import { PaymentStatus } from '@/types/show-registration-types';
import type { ReportEntry } from '@/lib/reports/types';

function entry(overrides: Partial<ReportEntry> & Pick<ReportEntry, 'id' | 'callName'>) {
  return {
    armband: '101',
    runOrder: 1,
    breed: 'Lab',
    handler: 'Hal Jones',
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
    trialNumber: '1',
    ...overrides,
  } satisfies ReportEntry;
}

const entries: ReportEntry[] = [
  // Tucker: handled by Hal, paid by owner Gina.
  entry({
    id: 'tucker',
    callName: 'Tucker',
    handler: 'Hal Jones',
    payerId: 'gina',
    payerName: 'Gina Jones',
    classElement: 'Container',
    classLevel: 'Novice',
  }),
  // Mabel: two classes, two handlers, one payer.
  entry({
    id: 'mabel-container',
    callName: 'Mabel',
    handler: 'Cara Evans',
    payerId: 'cara',
    payerName: 'Cara Evans',
    classElement: 'Container',
    classLevel: 'Novice',
    classSection: 'A',
  }),
  entry({
    id: 'mabel-interior',
    callName: 'Mabel',
    handler: 'Dan Fox',
    payerId: 'cara',
    payerName: 'Cara Evans',
    classElement: 'Interior',
    classLevel: 'Novice',
    classSection: 'B',
  }),
  // No entry form: the entry is its own payer.
  entry({
    id: 'formless',
    callName: 'Rosie',
    handler: 'Kim Green',
    payerId: 'kim',
    payerName: 'Kim Green',
  }),
];

describe('Financial Report sections by payer (MYK9-2723)', () => {
  it('puts a line under the payer, not the handler', () => {
    const sections = groupFinancialLinesByPayer(calculateFinancialReportTotals(entries).lines);

    const gina = sections.find(section => section.payer === 'Gina Jones');
    expect(gina?.lines.map(line => line.entry.callName)).toEqual(['Tucker']);
    expect(sections.some(section => section.payer === 'Hal Jones')).toBe(false);
  });

  it('keeps both of one payer dog classes together and gives the other handler no section', () => {
    const sections = groupFinancialLinesByPayer(calculateFinancialReportTotals(entries).lines);

    const cara = sections.find(section => section.payer === 'Cara Evans');
    expect(cara?.lines.map(line => line.entry.id)).toEqual(['mabel-container', 'mabel-interior']);
    expect(sections.some(section => section.payer === 'Dan Fox')).toBe(false);
  });

  it('keeps every total identical to the handler grouping', () => {
    const totals = calculateFinancialReportTotals(entries);
    const sections = groupFinancialLinesByPayer(totals.lines);

    const handlerNet = new Map<string, number>();
    for (const line of totals.lines) {
      handlerNet.set(
        line.entry.handler,
        (handlerNet.get(line.entry.handler) ?? 0) + line.netRetained
      );
    }
    const handlerTotal = [...handlerNet.values()].reduce((sum, net) => sum + net, 0);
    const payerTotal = sections.reduce((sum, section) => sum + section.netRetained, 0);

    expect(payerTotal).toBe(handlerTotal);
    expect(payerTotal).toBe(totals.summary.netRetained);
    expect(sections.flatMap(section => section.lines)).toHaveLength(totals.lines.length);
    expect(totals.summary.collected).toBe(120);
    expect(totals.summary.netRetained).toBe(120);
  });

  it('sections by id, so two payers with one name stay apart', () => {
    const twins = [
      entry({ id: 'a', callName: 'A', payerId: 'p1', payerName: 'Pat Lee' }),
      entry({ id: 'b', callName: 'B', payerId: 'p2', payerName: 'Pat Lee' }),
    ];
    expect(groupFinancialLinesByPayer(calculateFinancialReportTotals(twins).lines)).toHaveLength(2);
  });

  it('renders a Class column and each payer subtotal', () => {
    render(
      <FinancialReport showName="Show" organization="AKC" sortOrder="current" entries={entries} />
    );

    expect(screen.getAllByRole('columnheader', { name: 'Class' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Interior Novice B')).toBeInTheDocument();
    expect(screen.getByText('Container Novice A')).toBeInTheDocument();
    expect(screen.queryByText('Hal Jones')).not.toBeInTheDocument();
    expect(screen.queryByText('Dan Fox')).not.toBeInTheDocument();
    expect(screen.getByText('Gina Jones Net Retained: $30.00')).toBeInTheDocument();
    const caraGroup = screen.getByText('Cara Evans').closest('.catalog-exhibitor-group');
    expect(caraGroup).not.toBeNull();
    expect(within(caraGroup as HTMLElement).getAllByText('Mabel')).toHaveLength(2);
    expect(screen.getByText('Cara Evans Net Retained: $60.00')).toBeInTheDocument();
  });
});
