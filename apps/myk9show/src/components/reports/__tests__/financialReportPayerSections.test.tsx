import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import { calculateFinancialReportTotals } from '../financialReportTotals';
import { formatFinancialLineClass, groupFinancialLinesByPayer } from '../financialReportSections';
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

  it('prints a neutral label, never the handler, for a payer whose name is unknown', () => {
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={[
          entry({ id: 'x', callName: 'Tucker', handler: 'Hal Jones', payerId: 'gina' }),
          entry({ id: 'y', callName: 'Pip', handler: 'Zed Park', payerId: 'registration:f1' }),
        ]}
      />
    );

    expect(screen.queryByText('Hal Jones')).not.toBeInTheDocument();
    expect(screen.queryByText('Zed Park')).not.toBeInTheDocument();
    expect(screen.getByText('Payer name not available')).toBeInTheDocument();
    expect(screen.getByText('Payer not loaded')).toBeInTheDocument();
    expect(screen.getByText('Payer name not available Net Retained: $30.00')).toBeInTheDocument();
  });

  it('groups a moved-up run under the payer of the entry that holds the money', () => {
    const source = entry({
      id: 'src',
      callName: 'Acorn',
      handler: 'Amy Old',
      payerId: 'amy',
      payerName: 'Amy Old',
      entryStatus: 'moved',
    });
    const destination = entry({
      id: 'dst',
      callName: 'Acorn',
      handler: 'Ben New',
      payerId: 'ben',
      payerName: 'Ben New',
      paymentStatus: PaymentStatus.PENDING,
      entryFee: 0,
      movedFromEntryId: 'src',
    });
    const sections = groupFinancialLinesByPayer(
      calculateFinancialReportTotals([source, destination]).lines
    );

    expect(sections.map(section => section.payer)).toEqual(['Amy Old']);
  });

  it('prints the stored class name, else element, level and section', () => {
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={[
          entry({
            id: 'n',
            callName: 'Named',
            payerId: 'p',
            payerName: 'Pat',
            classId: 'c0',
            className: 'Mystery Class',
          }),
          entry({
            id: 'a',
            callName: 'A',
            payerId: 'p',
            payerName: 'Pat',
            trialId: 't1',
            classId: 'c1',
            className: 'Interior Advanced',
            classElement: 'Interior',
            classLevel: 'Advanced',
          }),
          entry({
            id: 'b',
            callName: 'B',
            payerId: 'p',
            payerName: 'Pat',
            trialId: 't1',
            classId: 'c2',
            className: 'Interior Advanced Preliminary',
            classElement: 'Interior',
            classLevel: 'Advanced',
          }),
        ]}
      />
    );

    expect(screen.getByText('Mystery Class')).toBeInTheDocument();
    expect(screen.getByText('Interior Advanced')).toBeInTheDocument();
    expect(screen.getByText('Interior Advanced Preliminary')).toBeInTheDocument();
  });

  it('names a section from any of its lines, even when the unnamed line comes first', () => {
    const sections = groupFinancialLinesByPayer(
      calculateFinancialReportTotals([
        entry({ id: 'u', callName: 'U', handler: 'Zed Park', payerId: 'gina' }),
        entry({ id: 'v', callName: 'V', payerId: 'gina', payerName: 'Gina Jones' }),
      ]).lines
    );

    expect(sections.map(section => section.payer)).toEqual(['Gina Jones']);
    expect(sections[0]?.lines).toHaveLength(2);
  });

  it('prints the neutral label for a line with no payer id, never the handler', () => {
    const sections = groupFinancialLinesByPayer(
      calculateFinancialReportTotals([entry({ id: 'w', callName: 'W', handler: 'Zed Park' })]).lines
    );

    expect(sections.map(section => section.payer)).toEqual(['Payer name not available']);
  });
});

// MYK9-2743: the dress-rehearsal UKC data shape stores one name for both A and B.
describe('Financial Report Class column (MYK9-2743)', () => {
  const ukc = (id: string, section: string, className = 'Vehicle Novice') =>
    entry({
      id,
      callName: id,
      className,
      classElement: 'Vehicle',
      classLevel: 'Novice',
      classSection: section,
      payerId: 'gina',
      payerName: 'Gina Jones',
    });

  it('reads two UKC sections with one stored name differently, without moving any money', () => {
    const rows = [ukc('a-dog', 'A'), ukc('b-dog', 'B')];

    expect(rows.map(formatFinancialLineClass)).toEqual(['Vehicle Novice A', 'Vehicle Novice B']);
    const totals = calculateFinancialReportTotals(rows);
    expect(totals.lines).toHaveLength(2);
    expect(groupFinancialLinesByPayer(totals.lines)).toHaveLength(1);
    expect(totals.lines.reduce((sum, line) => sum + line.netRetained, 0)).toBe(60);
  });

  it('keeps the stored name when it agrees with element, level and section', () => {
    expect(formatFinancialLineClass(ukc('x', 'B', 'Vehicle Novice B'))).toBe('Vehicle Novice B');
    expect(
      formatFinancialLineClass(
        entry({
          id: 'y',
          callName: 'y',
          className: 'Interior Advanced Preliminary',
          classElement: 'Interior',
          classLevel: 'Advanced',
        })
      )
    ).toBe('Interior Advanced Preliminary');
  });

  it('composes from the fields when a class edit left a stale level in the stored name', () => {
    expect(
      formatFinancialLineClass(
        entry({
          id: 'z',
          callName: 'z',
          className: 'Interior Advanced',
          classElement: 'Interior',
          classLevel: 'Excellent',
        })
      )
    ).toBe('Interior Excellent');
  });
});
