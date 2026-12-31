import { render, screen, within } from '@/test/utils/testUtils';
import { formRead, formRow } from '@/components/reports/__tests__/formMoneyFixtures';
import type { ReportDefinition } from '@/lib/reports/types';
import type { Show } from '@/types/show-types';
import type { HostedReportData } from '../useHostedReportData';
import { FinancialReportExport } from '../FinancialReportExport';

// MYK9-3831: what the Financial Report's Export CSV actually downloads.
const { buildShowReportProps } = vi.hoisted(() => ({ buildShowReportProps: vi.fn() }));
vi.mock('../reportDataMapping', () => ({ buildShowReportProps }));

const trial = (id: string, date: string) => ({ id, trialNumber: '1', date, name: '' });
const entry = (id: string, callName: string, trialId: string) => ({
  id,
  callName,
  armband: '101',
  ownerName: 'Gina Jones',
  handler: 'Hal Jones',
  entryFee: 30,
  entryStatus: 'accepted',
  paymentStatus: 'paid_by_cash',
  paymentMethod: 'cash',
  trialId,
  trialNumber: '1',
  classElement: 'Buried',
  classLevel: 'Novice',
});

function renderExport(refundsWaiting: { isError: boolean; unknown: number }) {
  buildShowReportProps.mockReturnValue({
    entries: [entry('a', '=1+1', 't1'), entry('b', 'Fern', 't2')],
    allTrials: [trial('t1', '2026-04-12'), trial('t2', '2026-04-13')],
  });
  const hosted = {
    formMoney: {
      data: formRead([formRow({ entryIds: ['a', 'b'] })]),
      isLoading: false,
      isError: false,
    },
    refundsWaiting: {
      data: { byEntryId: new Map(), unknown: refundsWaiting.unknown },
      isLoading: false,
      isError: refundsWaiting.isError,
    },
  } as unknown as HostedReportData;
  return render(
    <FinancialReportExport
      report={{ id: 'financial' } as unknown as ReportDefinition}
      show={{ id: 's1' } as unknown as Show}
      trials={[]}
      classes={[]}
      entries={[]}
      trialId=""
      classId=""
      dogId=""
      sortOrder="current"
      hosted={hosted}
      ready
    />
  );
}

describe('Financial Report Export CSV', () => {
  it('writes a formula-like cell as text and dates each trial', async () => {
    const parts: string[] = [];
    vi.stubGlobal(
      'Blob',
      class {
        constructor(chunks: string[]) {
          parts.push(...chunks);
        }
      }
    );
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      const { user } = renderExport({ isError: false, unknown: 0 });

      await user.click(screen.getByRole('button', { name: 'Export CSV' }));
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: /export|download/i })
      );

      const csv = parts.join('');
      expect(csv).toContain('"\t=1+1"');
      expect(csv).toMatch(/"1 · [^"]*12[^"]*"/);
      expect(csv).toMatch(/"1 · [^"]*13[^"]*"/);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it.each([
    { isError: true, unknown: 0 },
    { isError: false, unknown: 1 },
  ])('does not export while refund decisions are missing (%o)', state => {
    renderExport(state);

    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});
