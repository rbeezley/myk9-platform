import { render, screen, within } from '@/test/utils/testUtils';
import { FinancialReport } from '../FinancialReport';
import {
  buildFinancialReportLines,
  calculateFinancialReportTotals,
  isEntryIncludedInFinancialReport,
} from '../financialReportTotals';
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
    classElement: 'Buried',
    classLevel: 'Novice',
    ...overrides,
  } satisfies ReportEntry;
}

const tucker = entry({ id: 'tucker', callName: 'Tucker', payerName: 'Gina Jones' });
// A wait-list offer that ran out unpaid: an entries row with no entry form.
const runOut = entry({
  id: 'run-out',
  callName: 'Rosie',
  entryStatus: 'promotion-expired',
  paymentStatus: PaymentStatus.PENDING,
  paymentMethod: null,
});
const FORMS = [
  formRow({
    formId: 'f-gina',
    payerName: 'Gina Jones',
    entryIds: ['tucker'],
    deskPaidCents: 3000,
    deskCashCents: 3000,
  }),
];

function renderReport(list: ReportEntry[], formlessEntryIds: string[]) {
  return render(
    <FinancialReport
      showName="Show"
      organization="AKC"
      sortOrder="current"
      entries={list}
      formMoney={{
        data: formRead(FORMS, { formlessEntryIds }),
        isLoading: false,
        isError: false,
      }}
    />
  );
}

// MYK9-3819: a run-out offer is not an entry and nothing is owed on it.
describe('Financial Report: a wait-list offer that ran out', () => {
  it('is not an entry and owes nothing', () => {
    expect(isEntryIncludedInFinancialReport(runOut)).toBe(false);
    // Entry Management keeps it in review as `pending`; its raw status still decides.
    expect(
      isEntryIncludedInFinancialReport({
        entryStatus: 'pending',
        rawEntryStatus: 'promotion-expired',
      })
    ).toBe(false);
    const totals = calculateFinancialReportTotals([tucker, runOut]);
    expect(totals.summary.count).toBe(1);
    expect(totals.summary.outstanding).toBe(0);
  });

  it('is not listed under the no-form heading when it holds no money', () => {
    const sections = buildFinancialReportFormSections(
      buildFinancialReportLines([tucker, runOut]).lines,
      FORMS,
      ['run-out']
    );
    expect(sections.some(section => section.payer === NO_ENTRY_FORM)).toBe(false);
    expect(sections.flatMap(s => s.lines.map(line => line.entry.id))).toEqual(['tucker']);
  });

  it('prints no "Unpaid" line and no left-out money notice for it', () => {
    renderReport([tucker, runOut], ['run-out']);
    expect(screen.queryByText(NO_ENTRY_FORM)).not.toBeInTheDocument();
    expect(screen.queryByText(/has no entry form/)).not.toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Rosie/ })).not.toBeInTheDocument();
  });

  it('still names another formless entry beside it', () => {
    const late = entry({ id: 'late', callName: 'Bravo' });
    renderReport([tucker, runOut, late], ['run-out', 'late']);
    expect(
      screen.getByText(/1 entry has no entry form, so any money recorded on it/)
    ).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Bravo/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Rosie/ })).not.toBeInTheDocument();
  });

  it('still lists one paid late, saying the offer expired', () => {
    const paidLate = { ...runOut, paymentStatus: 'paid', paymentMethod: 'card' };
    renderReport([tucker, paidLate], ['run-out']);
    const line = screen.getByRole('row', { name: /Rosie/ });
    expect(within(line).getByText('Paid · Waitlist offer expired')).toBeInTheDocument();
  });
});
