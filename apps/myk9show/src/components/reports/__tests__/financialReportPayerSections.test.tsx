import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport, FORM_DETAILS_NOT_LOADED } from '../FinancialReport';
import { buildFinancialReportLines } from '../financialReportTotals';
import { formatFinancialLineClass, PAYER_NAME_UNAVAILABLE } from '../financialReportSections';
import { buildFinancialReportFormSections, NO_ENTRY_FORM } from '../financialReportForms';
import { formRead, formRow } from './formMoneyFixtures';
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

// Gina's form holds Tucker (handled by Hal). Cara's form holds both of Mabel's runs, one
// handled by Dan. Kim's entry has no form: the read lists it, with no money.
const FORMS = [
  formRow({
    formId: 'f-gina',
    payerName: 'Gina Jones',
    entryIds: ['tucker'],
    deskPaidCents: 3000,
    deskCashCents: 3000,
  }),
  formRow({
    formId: 'f-cara',
    payerName: 'Cara Evans',
    entryIds: ['mabel-container', 'mabel-interior'],
    deskPaidCents: 6000,
    deskCashCents: 6000,
  }),
];
const money = { formMoney: { data: formRead(FORMS), isLoading: false, isError: false } };

function sectionsFor(list: ReportEntry[], rows = FORMS) {
  return buildFinancialReportFormSections(buildFinancialReportLines(list).lines, rows);
}

// MYK9-2723, MYK9-2710 decision 3: a section is an entry form, headed by the form's person.
describe('Financial Report sections by entry form', () => {
  // Codex 4869 r1: every line prints exactly once, and the footers add up to the show.
  it('prints every line once and the form footers add up to Net Retained', () => {
    const sections = sectionsFor(entries);
    const ids = sections.flatMap(section => section.lines.map(line => line.entry.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(entries.map(e => e.id).sort());

    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={entries}
        {...money}
      />
    );
    const footerNets = screen
      .getAllByText(/: Collected .* · Net /)
      .map(node => Number(/Net \$([\d.,]+)/.exec(node.textContent ?? '')![1]!.replace(',', '')));
    const total = Number(
      /Net Retained: \$([\d.,]+)/.exec(screen.getByText(/^Net Retained:/).textContent ?? '')![1]
    );
    expect(footerNets.reduce((sum, value) => sum + value, 0)).toBeCloseTo(total, 2);
  });

  it("puts a line under the form's person, not the handler", () => {
    const gina = sectionsFor(entries).find(section => section.payer === 'Gina Jones');
    expect(gina?.lines.map(line => line.entry.callName)).toEqual(['Tucker']);
    expect(sectionsFor(entries).some(section => section.payer === 'Hal Jones')).toBe(false);
  });

  it('keeps both of one form dog classes together and gives the other handler no section', () => {
    const sections = sectionsFor(entries);
    const cara = sections.find(section => section.payer === 'Cara Evans');
    expect(cara?.lines.map(line => line.entry.id)).toEqual(['mabel-container', 'mabel-interior']);
    expect(sections.some(section => section.payer === 'Dan Fox')).toBe(false);
  });

  it('puts an entry with no form under the no-form heading, with no money', () => {
    const sections = buildFinancialReportFormSections(
      buildFinancialReportLines(entries).lines,
      FORMS,
      ['formless']
    );
    const noForm = sections.find(section => section.payer === NO_ENTRY_FORM);
    expect(noForm?.lines.map(line => line.entry.id)).toEqual(['formless']);
    expect(noForm?.footer).toBeNull();
    expect(sections.some(section => section.payer === 'Kim Green')).toBe(false);
  });

  it('keeps two forms with one person name apart', () => {
    const twins = [entry({ id: 'a', callName: 'A' }), entry({ id: 'b', callName: 'B' })];
    const rows = [
      formRow({ formId: 'p1', payerName: 'Pat Lee', entryIds: ['a'] }),
      formRow({ formId: 'p2', payerName: 'Pat Lee', entryIds: ['b'] }),
    ];
    expect(sectionsFor(twins, rows)).toHaveLength(2);
  });

  it("prints the neutral label, never the handler, for a form whose person's name is unknown", () => {
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={[entry({ id: 'x', callName: 'Tucker', handler: 'Hal Jones' })]}
        formMoney={{
          data: formRead([
            formRow({ formId: 'f', entryIds: ['x'], deskPaidCents: 3000, deskCashCents: 3000 }),
          ]),
          isLoading: false,
          isError: false,
        }}
      />
    );
    expect(screen.queryByText('Hal Jones')).not.toBeInTheDocument();
    expect(screen.getByText(PAYER_NAME_UNAVAILABLE)).toBeInTheDocument();
  });

  it('renders a Class column and each form footer', () => {
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={entries}
        {...money}
      />
    );

    expect(screen.getAllByRole('columnheader', { name: 'Class' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Interior Novice B')).toBeInTheDocument();
    expect(screen.getByText('Container Novice A')).toBeInTheDocument();
    expect(screen.queryByText('Hal Jones')).not.toBeInTheDocument();
    expect(screen.queryByText('Dan Fox')).not.toBeInTheDocument();
    expect(screen.getByText(/^Gina Jones: Collected \$30\.00/)).toBeInTheDocument();
    const caraGroup = screen.getByText('Cara Evans').closest('.catalog-exhibitor-group');
    expect(caraGroup).not.toBeNull();
    expect(within(caraGroup as HTMLElement).getAllByText('Mabel')).toHaveLength(2);
    expect(screen.getByText(/^Cara Evans: Collected \$60\.00/)).toBeInTheDocument();
    // Kim's entry has no form: listed with no money, so it is not in the net.
    expect(screen.getByText('Net Retained: $90.00')).toBeInTheDocument();
  });

  it('puts a moved-up run under the form that holds both halves', () => {
    const source = entry({ id: 'src', callName: 'Acorn', entryStatus: 'moved' });
    const destination = entry({
      id: 'dst',
      callName: 'Acorn',
      handler: 'Ben New',
      paymentStatus: PaymentStatus.PENDING,
      entryFee: 0,
      movedFromEntryId: 'src',
    });
    const sections = sectionsFor(
      [source, destination],
      [formRow({ formId: 'f-amy', payerName: 'Amy Old', entryIds: ['src', 'dst'] })]
    );
    expect(sections.map(section => section.payer)).toEqual(['Amy Old']);
    expect(sections[0]?.lines.map(line => line.entry.id)).toEqual(['dst']);
  });

  it('prints the stored class name, else element, level and section', () => {
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={[
          entry({ id: 'n', callName: 'Named', classId: 'c0', className: 'Mystery Class' }),
          entry({
            id: 'a',
            callName: 'A',
            trialId: 't1',
            classId: 'c1',
            className: 'Interior Advanced',
            classElement: 'Interior',
            classLevel: 'Advanced',
          }),
          entry({
            id: 'b',
            callName: 'B',
            trialId: 't1',
            classId: 'c2',
            className: 'Interior Advanced Preliminary',
            classElement: 'Interior',
            classLevel: 'Advanced',
          }),
        ]}
        formMoney={{
          data: formRead([formRow({ formId: 'f', payerName: 'Pat', entryIds: ['n', 'a', 'b'] })]),
          isLoading: false,
          isError: false,
        }}
      />
    );

    expect(screen.getByText('Mystery Class')).toBeInTheDocument();
    expect(screen.getByText('Interior Advanced')).toBeInTheDocument();
    expect(screen.getByText('Interior Advanced Preliminary')).toBeInTheDocument();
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
    const sections = sectionsFor(rows, [formRow({ formId: 'f', entryIds: ['a-dog', 'b-dog'] })]);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.lines.map(line => line.entry.id)).toEqual(['a-dog', 'b-dog']);
    // No money moves: the two $30 fees are still $60 gross.
    expect(sections[0]?.lines.reduce((sum, line) => sum + line.gross, 0)).toBe(60);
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

describe('Financial Report when an entry form did not load (MYK9-3472)', () => {
  const renderReport = (list: ReportEntry[]) =>
    render(
      <FinancialReport
        showName="Show"
        organization="AKC"
        sortOrder="current"
        entries={list}
        {...money}
      />
    );

  it('says so and prints Unknown for that dog, not its own unpaid status', () => {
    renderReport(
      entries.map(e =>
        e.id === 'tucker'
          ? { ...e, paymentStatus: PaymentStatus.PENDING, enrollmentReadFailed: true }
          : e
      )
    );

    expect(screen.getByText(FORM_DETAILS_NOT_LOADED)).toBeInTheDocument();
    const line = screen.getByRole('row', { name: /Tucker/ });
    expect(within(line).getByText('Unknown')).toBeInTheDocument();
  });

  it('shows no warning when every form loaded', () => {
    renderReport(entries);

    expect(screen.queryByText(FORM_DETAILS_NOT_LOADED)).not.toBeInTheDocument();
  });
});
