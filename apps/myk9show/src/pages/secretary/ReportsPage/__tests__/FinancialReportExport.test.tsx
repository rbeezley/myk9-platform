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

function exportElement(refundsWaiting: {
  isError: boolean;
  unknown: number;
  waitingIds?: string[];
}) {
  buildShowReportProps.mockReturnValue({
    entries: [entry('a', '=1+1', 't1'), { ...entry('b', 'Fern', 't2'), entryStatus: 'withdrawn' }],
    allTrials: [trial('t1', '2026-04-12'), trial('t2', '2026-04-13')],
  });
  const hosted = {
    formMoney: {
      data: formRead([formRow({ entryIds: ['a', 'b'], deskPaidCents: 6000, deskCashCents: 6000 })]),
      isLoading: false,
      isError: false,
    },
    refundsWaiting: {
      data: {
        byEntryId: new Map((refundsWaiting.waitingIds ?? []).map(id => [id, { reasonCode: null }])),
        unknown: refundsWaiting.unknown,
      },
      isLoading: false,
      isError: refundsWaiting.isError,
    },
  } as unknown as HostedReportData;
  return (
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

const renderExport = (state: Parameters<typeof exportElement>[0]) => render(exportElement(state));

/** Collects what the download writes; call the returned function to read it. */
function captureDownload() {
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
  return () => parts.join('');
}

const confirmDownload = () =>
  within(screen.getByRole('dialog')).getByRole('button', { name: /export|download/i });

describe('Financial Report Export CSV', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writes a formula-like cell as text and dates each trial', async () => {
    const csv = captureDownload();
    const { user } = renderExport({ isError: false, unknown: 0 });

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await user.click(confirmDownload());

    expect(csv()).toContain('"\t=1+1"');
    expect(csv()).toMatch(/"1 · [^"]*12[^"]*"/);
    expect(csv()).toMatch(/"1 · [^"]*13[^"]*"/);
  });

  it('writes what was complete when asked, though a refresh fails behind the dialog', async () => {
    const csv = captureDownload();
    const { user, rerender } = renderExport({ isError: false, unknown: 0, waitingIds: ['b'] });
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    rerender(exportElement({ isError: true, unknown: 1 }));
    await user.click(confirmDownload());

    expect(csv()).toContain('Refund waiting for a decision');
  });

  it.each([
    { isError: true, unknown: 0 },
    { isError: false, unknown: 1 },
  ])('does not export while refund decisions are missing (%o)', state => {
    renderExport(state);

    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});
