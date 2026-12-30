import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import ReportsPage, { resolveInitialReportId, resolveInitialReportScope } from '../index';
import { printIframe } from '../reportPreviewUtils';

const mockReportState = vi.hoisted(() => ({
  trialOneRegistryId: 'AKC',
  trialTwoRegistryId: null as string | null,
  isLoading: false,
  /** True leaves the Buried Novice class with no judge. */
  classOneUnjudged: false,
  /** Overrides the derived state so the paused/stale paths are reachable. */
  dataState: null as null | 'loading' | 'unavailable' | 'stale' | 'refreshing' | 'error' | 'ready',
}));

const mockPrintState = vi.hoisted(() => ({
  records: [] as Array<Record<string, unknown>>,
  isLoading: false,
  isError: false,
  syncFailed: false,
  syncPending: false,
}));

const recordPrinted = vi.hoisted(() => vi.fn(async () => ({ id: 'print-new' })));
vi.mock('@/features/show-map/cockpit/paperworkPrintActions', () => ({
  recordPaperworkPrinted: recordPrinted,
}));

// The test renderer mounts no <Toaster/>, so a toast never reaches the DOM.
// Assert on what the page asked for instead.
const toastSpy = vi.hoisted(() => ({ called: vi.fn() }));
vi.mock('sonner', () => {
  const toast = Object.assign((...args: unknown[]) => toastSpy.called(...args), {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    dismiss: vi.fn(),
    custom: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    promise: vi.fn(),
  });
  return { toast, Toaster: () => null };
});

vi.mock('@/hooks/useAuthContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/hooks/useAuthContext')>();
  return {
    useAuthContext: () => ({ ...actual.useAuthContext(), user: { id: 'secretary-1' } }),
  };
});

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: { id: 'show-1', name: 'Spring Scent Trial 2026' },
    isLoading: false,
    isError: false,
    hasData: true,
  }),
}));

vi.mock('@/hooks/queries/useReportData', () => ({
  useReportData: () => ({
    show: { id: 'show-1', name: 'Spring Scent Trial 2026' },
    trials: [
      {
        id: 'trial-1',
        name: 'Trial 1',
        trial_number: 'Trial 1',
        event_number: '2026123401',
        date: '2026-04-12',
        registry_id: mockReportState.trialOneRegistryId,
      },
      {
        id: 'trial-2',
        name: 'Trial 2',
        trial_number: 'Trial 2',
        date: '2026-04-13',
        registry_id: mockReportState.trialTwoRegistryId,
      },
    ],
    classes: mockReportState.isLoading
      ? undefined
      : [
          {
            id: 'class-1',
            element: 'Buried',
            level: 'Novice',
            section: '',
            trial_id: 'trial-1',
            judge: mockReportState.classOneUnjudged ? 'TBD' : 'Pat Judge',
            time_limit_seconds: 120,
            time_limit_area2_seconds: null,
            time_limit_area3_seconds: null,
            num_areas: 1,
          },
          {
            id: 'class-2',
            element: 'Interior',
            level: 'Advanced',
            section: '',
            trial_id: 'trial-2',
            judge: 'Sam Judge',
          },
        ],
    entries: mockReportState.isLoading
      ? undefined
      : [
          {
            id: 'entry-1',
            class_id: 'class-1',
            armband: 101,
            run_order: 1,
            check_in_status: 'checked-in',
            is_scored: false,
            result_status: null,
            search_time_seconds: null,
            total_faults: null,
            final_placement: null,
            entry_fee: null,
            payment_status: null,
            payment_method: null,
            entry_source: null,
            is_day_of_show: false,
            dog: {
              call_name: 'Star',
              breed: 'Golden Retriever',
              owner: { first_name: 'Sarah', last_name: 'Johnson' },
            },
          },
        ],
    // Derived exactly as useReportData derives them, so the mock cannot
    // express a combination the real hook never returns (e.g. dataState
    // 'stale' with isLoading false).
    ...(() => {
      const dataState =
        mockReportState.dataState ?? (mockReportState.isLoading ? 'loading' : 'ready');
      return {
        dataState,
        isReady: dataState === 'ready',
        isLoading: dataState === 'loading' || dataState === 'stale',
        isError: dataState === 'error',
      };
    })(),
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/queries/useEntryFormData', () => ({
  useEntryFormData: () => ({
    secretaryRead: {
      hasData: true,
      isPlaceholderData: false,
      fetchStatus: 'idle',
      isError: false,
    },
    secretaryUnread: false,
    dogs: [
      {
        dogId: 'dog-1',
        callName: 'Star',
        breed: 'Golden Retriever',
        sex: 'Female',
        dateOfBirth: '2022-03-15',
        registration: {
          registeredName: "GCH Oakwood's Rising Star",
          registrationNumber: 'DN12345678',
          organization: 'AKC',
          variety: null,
        },
        breeder: 'John Doe',
        sire: "CH Oakwood's Golden Boy",
        dam: "Oakwood's Shining Light",
        owner: {
          firstName: 'Sarah',
          lastName: 'Johnson',
          streetAddress: '456 Oak Ave',
          city: 'Dallas',
          state: 'TX',
          zipCode: '75001',
          phone: '(214) 555-0123',
          email: 'sarah@example.com',
        },
        handler: null,
        armband: 101,
        entries: [
          {
            id: 'entry-1',
            trialId: 'trial-1',
            classId: 'class-1',
            element: 'Buried',
            level: 'Novice',
            armband: 101,
            handler: null,
            submittedAt: '2026-04-01T12:00:00Z',
          },
        ],
        agreementDate: '2026-04-01T12:00:00Z',
      },
    ],
    secretary: {
      name: 'Taylor Secretary',
      streetAddress: null,
      city: null,
      state: null,
      zipCode: null,
    },
    trials: [{ id: 'trial-1', date: '2026-04-12', trialNumber: 1 }],
    classes: [],
    show: null,
    isLoading: false,
    isError: false,
    readiness: { hasData: true, isPlaceholderData: false, fetchStatus: 'idle', isError: false },
  }),
}));

vi.mock('@/features/show-map/cockpit/useShowPaperworkPrints', () => ({
  useShowPaperworkPrints: () => ({
    data: mockPrintState.records,
    isLoading: mockPrintState.isLoading,
    isError: mockPrintState.isError,
    syncFailed: mockPrintState.syncFailed,
    syncPending: mockPrintState.syncPending,
  }),
}));

vi.mock('../reportPreviewUtils', () => ({
  printIframe: vi.fn(() => 'printed'),
}));

// MYK9-1320: the trial's money is the same FinancialSummary the trial page's Financials tab was.
vi.mock('@/components/secretary/FinancialSummary', () => ({
  FinancialSummary: ({ trialId }: { trialId: string }) => (
    <div data-testid="financial-summary" data-trial-id={trialId} />
  ),
}));

vi.mock('../ReportPreview', () => ({
  ReportPreview: (props: { trialId: string; classId: string }) => (
    <div data-testid="report-preview" data-trial-id={props.trialId} data-class-id={props.classId}>
      Preview
    </div>
  ),
}));

// Every describe in this file resets ALL the mock state. The page-level one used to reset it
// alone, so under --sequence.shuffle a `classOneUnjudged = true` test leaked into the
// resolveInitialReportScope tests below and replaced their "Pick a trial" reason (MYK9-1893).
function resetMockState() {
  mockReportState.trialOneRegistryId = 'AKC';
  mockReportState.trialTwoRegistryId = null;
  mockReportState.isLoading = false;
  mockReportState.classOneUnjudged = false;
  mockReportState.dataState = null;
  mockPrintState.records = [];
  mockPrintState.isLoading = false;
  mockPrintState.isError = false;
  mockPrintState.syncFailed = false;
  mockPrintState.syncPending = false;
  recordPrinted.mockClear();
  toastSpy.called.mockClear();
}

describe('ReportsPage', () => {
  beforeEach(() => {
    resetMockState();
  });

  describe('Trial financials (MYK9-1320)', () => {
    // MYK9-3251: the card is the "Trial entries and fees" view inside the Financial Report.
    // Scoped to the header: a role query over the whole page is slow in jsdom.
    const header = () => screen.getByTestId('selected-report-header');
    const trialFeesView = () =>
      within(header()).getByRole('button', { name: 'Trial entries and fees' });

    it('opens the Trial entries and fees view from a trial financials link', () => {
      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports?financialsTrial=trial-1' });

      expect(trialFeesView()).toHaveAttribute('aria-pressed', 'true');
      const card = screen.getByTestId('trial-financials-card');
      expect(within(card).getByTestId('financial-summary')).toHaveAttribute(
        'data-trial-id',
        'trial-1'
      );
      expect(within(card).getByRole('button', { name: 'Trial 1 · 4/12/2026' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      // The view shows entries and fees only: the report preview, Print and Download are hidden.
      expect(screen.getByTestId('report-workspace')).toHaveClass('hidden');
      // Focus lands on the visible report region, not the hidden controls.
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Selected report' }));
    });

    it('a launcher link to the Financial Report opens the report, not the trial view left open', () => {
      function Jump() {
        const navigate = useNavigate();
        return (
          <button type="button" onClick={() => navigate('?report=financial-report')}>
            jump
          </button>
        );
      }
      render(
        <>
          <Jump />
          <ReportsPage />
        </>,
        { initialRoute: '/shows/show-1/reports?financialsTrial=trial-1' }
      );
      expect(screen.getByTestId('report-workspace')).toHaveClass('hidden');

      fireEvent.click(screen.getByRole('button', { name: 'jump' }));

      expect(within(header()).getByRole('button', { name: 'Financial Report' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(screen.getByTestId('report-workspace')).not.toHaveClass('hidden');
    });

    it('Back from a launcher link returns to the Trial entries and fees view it left', async () => {
      function Nav() {
        const navigate = useNavigate();
        return (
          <>
            <button type="button" onClick={() => navigate('?report=financial-report')}>
              jump
            </button>
            <button type="button" onClick={() => navigate(-1)}>
              back
            </button>
          </>
        );
      }
      render(
        <>
          <Nav />
          <ReportsPage />
        </>,
        { initialRoute: '/shows/show-1/reports?financialsTrial=trial-1' }
      );
      fireEvent.click(screen.getByRole('button', { name: 'jump' }));
      expect(screen.getByTestId('report-workspace')).not.toHaveClass('hidden');

      fireEvent.click(screen.getByRole('button', { name: 'back' }));

      await waitFor(() => expect(trialFeesView()).toHaveAttribute('aria-pressed', 'true'));
      expect(screen.getByTestId('report-workspace')).toHaveClass('hidden');
      expect(
        within(screen.getByTestId('trial-financials-card')).getByTestId('financial-summary')
      ).toHaveAttribute('data-trial-id', 'trial-1');
    });

    it('keeps the view on its own trial pick: it neither reads nor moves the report scope', async () => {
      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=financial-report&trialId=trial-2',
      });
      expect(screen.getByTestId('report-preview')).toHaveAttribute('data-trial-id', 'trial-2');

      await userEvent.click(trialFeesView());
      const card = screen.getByTestId('trial-financials-card');
      // `trialId` scopes the report, not the view.
      expect(within(card).queryByTestId('financial-summary')).not.toBeInTheDocument();
      await userEvent.click(within(card).getByRole('button', { name: 'Trial 1 · 4/12/2026' }));
      expect(within(card).getByTestId('financial-summary')).toHaveAttribute(
        'data-trial-id',
        'trial-1'
      );

      // fireEvent: user-event's pointer walk over the full page takes seconds in jsdom here.
      fireEvent.click(within(header()).getByRole('button', { name: 'Financial Report' }));
      expect(screen.getByTestId('report-workspace')).not.toHaveClass('hidden');
      expect(screen.getByTestId('report-preview')).toHaveAttribute('data-trial-id', 'trial-2');
    });

    it('asks for a trial, and offers each one, when none is picked', async () => {
      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports?report=financial-report' });
      await userEvent.click(trialFeesView());

      const card = screen.getByTestId('trial-financials-card');
      expect(within(card).queryByTestId('financial-summary')).not.toBeInTheDocument();
      expect(within(card).getByText(/Pick a trial/)).toBeInTheDocument();

      await userEvent.click(within(card).getByRole('button', { name: 'Trial 2 · 4/13/2026' }));

      expect(within(card).getByTestId('financial-summary')).toHaveAttribute(
        'data-trial-id',
        'trial-2'
      );
    });

    it('offers the view only on the Financial Report', () => {
      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });
      expect(screen.queryByRole('group', { name: 'Financial view' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('trial-financials-card')).not.toBeInTheDocument();
    });

    it('keeps every trial offered after a pick, so another trial is one tap away', async () => {
      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports?financialsTrial=trial-1' });

      const card = screen.getByTestId('trial-financials-card');
      expect(within(card).getByRole('button', { name: 'Trial 1 · 4/12/2026' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );

      await userEvent.click(within(card).getByRole('button', { name: 'Trial 2 · 4/13/2026' }));

      expect(within(card).getByTestId('financial-summary')).toHaveAttribute(
        'data-trial-id',
        'trial-2'
      );
    });
  });

  it('renders "Reports" title', () => {
    render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });
    expect(screen.getByText('Reports')).toBeInTheDocument();
  });

  it('has no intro line (MYK9-3251); Mark printed is offered on the print notice', () => {
    render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });
    expect(screen.queryByText(/Pick a report, narrow it/)).not.toBeInTheDocument();
    expect(screen.queryByText(/choose Mark printed/)).not.toBeInTheDocument();
  });

  it('renders while report classes and entries are still loading', () => {
    mockReportState.isLoading = true;

    render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });

    expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
  });

  it('renders Print button', () => {
    render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });
    expect(screen.getByRole('button', { name: /print/i })).toBeInTheDocument();
  });

  it('follows ?report= when a launcher row changes it while the page is mounted (MYK9-3055)', async () => {
    function Jump() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('?report=scoresheet&trialId=trial-1')}>
          jump
        </button>
      );
    }
    render(
      <>
        <Jump />
        <ReportsPage />
      </>,
      { initialRoute: '/shows/show-1/reports?report=check-in-sheet' }
    );
    const pressed = () =>
      screen
        .getAllByTestId('report-card')
        .filter(card => card.querySelector('[aria-current="true"]'))
        .map(card => card.getAttribute('data-report-id'));
    expect(pressed()).toEqual(['check-in-sheet']);

    await userEvent.click(screen.getByRole('button', { name: 'jump' }));

    await waitFor(() => expect(pressed()).toEqual(['scoresheet']));
  });

  it('drops the old report scope when a launcher row switches reports, and sees the same row chosen again', async () => {
    function Jump({ to }: { to: string }) {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(to)}>
          {to}
        </button>
      );
    }
    render(
      <>
        <Jump to="/shows/show-1/reports?report=scoresheet" />
        <ReportsPage />
      </>,
      { initialRoute: '/shows/show-1/reports?report=check-in-sheet&trialId=trial-1' }
    );
    const trial = () => screen.getByRole('combobox', { name: 'Trial' });
    expect(trial()).not.toHaveTextContent('All Trials');

    await userEvent.click(screen.getByRole('button', { name: /report=scoresheet/ }));
    await waitFor(() => expect(trial()).toHaveTextContent('All Trials'));

    const card = (id: string) =>
      within(
        screen.getAllByTestId('report-card').find(c => c.getAttribute('data-report-id') === id)!
      ).getAllByRole('button')[0]!;
    await userEvent.click(card('check-in-sheet'));
    await userEvent.click(screen.getByRole('button', { name: /report=scoresheet/ }));
    await waitFor(() =>
      expect(
        screen
          .getAllByTestId('report-card')
          .find(c => c.getAttribute('data-report-id') === 'scoresheet')!
          .querySelector('[aria-current="true"]')
      ).not.toBeNull()
    );
  });

  it('keeps the trial when a report card is picked on the page, and clears it for a same-report launcher row (MYK9-3055)', async () => {
    function Jump({ to }: { to: string }) {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(to)}>
          go-{to}
        </button>
      );
    }
    render(
      <>
        <Jump to="/shows/show-1/reports?report=check-in-sheet" />
        <ReportsPage />
      </>,
      { initialRoute: '/shows/show-1/reports?report=check-in-sheet&trialId=trial-1' }
    );
    const trial = () => screen.getByRole('combobox', { name: 'Trial' });
    expect(trial()).not.toHaveTextContent('All Trials');

    const card = (id: string) =>
      screen.getAllByTestId('report-card').find(c => c.getAttribute('data-report-id') === id)!;
    await userEvent.click(within(card('scoresheet')).getAllByRole('button')[0]!);
    expect(trial()).not.toHaveTextContent('All Trials');

    // The launcher's row for the report already showing, without a scope, is still a navigation.
    await userEvent.click(screen.getByRole('button', { name: /go-/ }));
    await waitFor(() => expect(trial()).toHaveTextContent('All Trials'));
  });

  it('ignores the Edit show panel opening and closing while a report is on the page (MYK9-3055)', async () => {
    function Jump({ to }: { to: string }) {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(to)}>
          open-{to}
        </button>
      );
    }
    render(
      <>
        <Jump to="?report=check-in-sheet&trialId=trial-1&edit=true&editTab=fees" />
        <Jump to="?report=check-in-sheet&trialId=trial-1" />
        <ReportsPage />
      </>,
      { initialRoute: '/shows/show-1/reports?report=check-in-sheet&trialId=trial-1' }
    );
    const card = (id: string) =>
      screen.getAllByTestId('report-card').find(c => c.getAttribute('data-report-id') === id)!;
    await userEvent.click(within(card('scoresheet')).getAllByRole('button')[0]!);
    const pressed = () => card('scoresheet').querySelector('[aria-current="true"]');
    expect(pressed()).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /editTab=fees/ }));
    await userEvent.click(
      screen.getByRole('button', { name: /^open-\?report=check-in-sheet&trialId=trial-1$/ })
    );

    expect(pressed()).not.toBeNull();
    expect(screen.getByRole('combobox', { name: 'Trial' })).not.toHaveTextContent('All Trials');
  });

  it('shows existing print actor and timestamp with the shared stale vocabulary', () => {
    mockPrintState.records = [
      {
        id: 'print-1',
        reportId: 'check-in-sheet',
        coverage: {
          scopeKind: 'show',
          scope: { kind: 'show', showId: '' },
          subjectFingerprints: { 'entry:entry-1': 'different-print' },
          subjectScopes: {
            'entry:entry-1': { classIds: ['class-1'], trialIds: ['trial-1'] },
          },
        },
        fingerprint: 'different-report',
        printedAt: '2026-08-25T12:34:56.000Z',
        printedByName: 'Jannie Secretary',
      },
    ];

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    const status = screen.getByTestId('report-print-status');
    expect(status).toHaveTextContent('Stale');
    expect(status).toHaveTextContent('Printed by Jannie Secretary');
    expect(status).toHaveTextContent('2026');
    expect(status).not.toHaveTextContent(/superseded|unconfirmed/i);
  });

  it('says there are no eligible entries when every form is skipped (MYK9-2738)', async () => {
    vi.mocked(printIframe).mockReturnValueOnce('empty');
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });
    await user.click(screen.getByRole('button', { name: /^print$/i }));

    const lastToast = toastSpy.called.mock.calls.at(-1);
    expect(lastToast?.[0]).toBe('There are no eligible entries to print for this selection.');
  });

  it('still says the preview is building when it has not been built yet', async () => {
    vi.mocked(printIframe).mockReturnValueOnce('not-ready');
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });
    await user.click(screen.getByRole('button', { name: /^print$/i }));

    const lastToast = toastSpy.called.mock.calls.at(-1);
    expect(lastToast?.[0]).toBe('Still building the preview. It will be ready in a moment.');
  });

  it('does not offer to record a print while replicated status is loading', async () => {
    mockPrintState.isLoading = true;
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    expect(screen.getByTestId('report-print-status')).toHaveTextContent('Checking print status…');
    await user.click(screen.getByRole('button', { name: /^print$/i }));

    const lastToast = toastSpy.called.mock.calls.at(-1);
    expect(lastToast?.[0]).toMatch(/wait for print status/i);
    expect(lastToast?.[1]).toBeUndefined();
  });

  it.each([
    ['refreshing', 'Checking print status…'],
    ['error', 'Print status unavailable'],
  ] as const)(
    'does not claim Printed or offer to record while the class rows are %s',
    async (dataState, label) => {
      mockReportState.dataState = dataState;
      // A record whose fingerprint matches would read as current if the rows were trusted.
      mockPrintState.records = [];
      const user = userEvent.setup();

      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=check-in-sheet',
      });

      const status = screen.getByTestId('report-print-status');
      expect(status).toHaveTextContent(label);
      expect(status).not.toHaveTextContent('Not confirmed printed');
      await user.click(screen.getByRole('button', { name: /^print$/i }));
      expect(toastSpy.called.mock.calls.at(-1)?.[1]).toBeUndefined();
    }
  );

  it('does not offer to record a print when replicated status sync failed', async () => {
    mockPrintState.isError = true;
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    expect(screen.getByTestId('report-print-status')).toHaveTextContent('Print status unavailable');
    await user.click(screen.getByRole('button', { name: /^print$/i }));

    const lastToast = toastSpy.called.mock.calls.at(-1);
    expect(lastToast?.[0]).toMatch(/status is unavailable/i);
    expect(lastToast?.[1]).toBeUndefined();
  });

  // MYK9-3729: a sync that could not reach the server is not an unreadable print history.
  it('records a print on this device when the print history could not be synced', async () => {
    mockPrintState.syncFailed = true;
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    const status = screen.getByTestId('report-print-status');
    expect(status).toHaveTextContent('Not recorded on this device');
    expect(status).toHaveTextContent('Prints made on other devices could not be checked');
    expect(status).not.toHaveTextContent(/restart/i);
    // An unsynced history cannot say a report was never printed.
    expect(screen.queryByText('Not printed')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^print$/i }));

    expect(toastSpy.called.mock.calls.at(-1)).toEqual([
      'Print dialog opened.',
      { action: expect.objectContaining({ label: 'Mark printed' }) },
    ]);

    const [, options] = toastSpy.called.mock.calls.at(-1) as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    await waitFor(() =>
      expect(recordPrinted).toHaveBeenCalledWith(
        expect.objectContaining({
          descriptor: expect.objectContaining({
            reportId: 'check-in-sheet',
            fingerprint: expect.any(String),
          }),
          user: expect.objectContaining({ id: 'secretary-1' }),
        })
      )
    );
  });

  // The device may not have the show's print history yet, so a missing record proves nothing.
  it('shows no Not printed chip before the first history sync settles', () => {
    mockPrintState.syncPending = true;

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    expect(screen.queryByText('Not printed')).toBeNull();
  });

  it('shows Not printed chips once the history is known', () => {
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=check-in-sheet',
    });

    expect(screen.queryAllByText('Not printed').length).toBeGreaterThan(0);
  });

  it('no longer points at the retired emergency packet tool', () => {
    render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });

    expect(screen.queryByRole('heading', { name: 'Emergency Trial Packet' })).toBeNull();
    expect(screen.queryByText(/emergency paper fallback/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /open it in show tools/i })).toBeNull();
  });

  it('offers the official AKC entry form PDF when a dog is selected', async () => {
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=akc-scent-work-entry-form&dogId=dog-1',
    });

    expect(
      await screen.findByRole('button', { name: /Download AKC Entry Form PDF/i })
    ).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Signature');
  });

  it('offers the official AKC entry form packet when all dogs are selected', async () => {
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=akc-scent-work-entry-form',
    });

    expect(
      await screen.findByRole('button', { name: /Download AKC Entry Form Packet/i })
    ).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Signature');
  });

  it.each([
    ['AKC', true],
    ['UKC', false],
  ])(
    'offers the AKC half sheet in Sheet size on a %s trial: %s (MYK9-3818)',
    async (registry, offered) => {
      mockReportState.trialOneRegistryId = registry;
      const user = userEvent.setup();

      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=scoresheet&trialId=trial-1&classId=class-1',
      });

      await user.click(await screen.findByRole('combobox', { name: /sheet size/i }));
      await screen.findByRole('option', { name: /quarter sheet/i });
      expect(Boolean(screen.queryByRole('option', { name: /AKC half sheet/i }))).toBe(offered);
      await user.click(
        screen.getByRole('option', { name: offered ? /AKC half sheet/i : /quarter sheet/i })
      );
      expect(await screen.findByRole('button', { name: 'Download PDF' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: /Download AKC Score Sheet PDF/i })).toBeNull();
    }
  );

  it.each([
    ['a UKC trial with All Classes', 'UKC', null, '&trialId=trial-1'],
    ['All Trials with AKC and UKC trials', 'AKC', 'UKC', ''],
  ])('keeps the AKC half sheet out of Sheet size: %s', async (_name, one, two, scope) => {
    mockReportState.trialOneRegistryId = one;
    mockReportState.trialTwoRegistryId = two;
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: `/shows/show-1/reports?report=scoresheet${scope}`,
    });

    await user.click(await screen.findByRole('combobox', { name: /sheet size/i }));
    await screen.findByRole('option', { name: /quarter sheet/i });
    expect(screen.queryByRole('option', { name: /AKC half sheet/i })).toBeNull();
  });

  it('does not offer AKC official PDFs for AKC-specific trial reports on a non-AKC trial', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=akc-judge-report&trialId=trial-1',
    });

    await screen.findByRole('button', { name: /print/i });
    expect(screen.queryByRole('button', { name: /Download AKC Judge PDF/i })).toBeNull();
  });

  it('does not offer the AKC trial chairman PDF for a non-AKC trial', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=trial-chairman-report&trialId=trial-1',
    });

    await screen.findByRole('button', { name: /print/i });
    expect(screen.queryByRole('button', { name: /Download AKC Trial Chairman PDF/i })).toBeNull();
  });

  it('does not offer AKC entry or certification PDFs for a selected non-AKC trial', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    const { unmount } = render(<ReportsPage />, {
      initialRoute:
        '/shows/show-1/reports?report=akc-scent-work-entry-form&trialId=trial-1&dogId=dog-1',
    });

    await screen.findByRole('button', { name: /print/i });
    expect(screen.queryByRole('button', { name: /Download AKC Entry Form PDF/i })).toBeNull();

    unmount();
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=judges-certification&trialId=trial-1',
    });

    await screen.findByRole('button', { name: /print/i });
    expect(
      screen.queryByRole('button', { name: /Download AKC Certification Page PDF/i })
    ).toBeNull();
  });

  it('withholds Print for an HTML report from another registry', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=trial-secretary-report&trialId=trial-1',
    });

    expect(await screen.findByRole('button', { name: /^print$/i })).toBeDisabled();
  });

  it('withholds the UKC entry packet on an AKC show with no trial selected', async () => {
    mockReportState.trialOneRegistryId = 'AKC';
    mockReportState.trialTwoRegistryId = 'AKC';

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=ukc-nosework-entry-form',
    });

    await screen.findByTestId('report-preview');
    expect(screen.queryByRole('button', { name: /Download UKC Entry Form/i })).toBeNull();
  });

  it('withholds the download of a downloadable report from another registry (preview notice is covered in ReportPreview.test)', async () => {
    mockReportState.trialOneRegistryId = 'AKC';

    render(<ReportsPage />, {
      initialRoute:
        '/shows/show-1/reports?report=ukc-nosework-entry-form&trialId=trial-1&dogId=dog-1',
    });

    await screen.findByTestId('report-preview');
    expect(screen.queryByRole('button', { name: /Download UKC Entry Form/i })).toBeNull();
  });

  it('offers the official UKC entry form PDF when a UKC trial and dog are selected', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    render(<ReportsPage />, {
      initialRoute:
        '/shows/show-1/reports?report=ukc-nosework-entry-form&trialId=trial-1&dogId=dog-1',
    });

    expect(
      await screen.findByRole('button', { name: /Download UKC Entry Form PDF/i })
    ).toBeEnabled();
  });

  it('offers the official UKC change entry PDF when a UKC trial, class, and dog are selected', async () => {
    mockReportState.trialOneRegistryId = 'UKC';

    render(<ReportsPage />, {
      initialRoute:
        '/shows/show-1/reports?report=ukc-nosework-change-entry-form&trialId=trial-1&classId=class-1&dogId=dog-1',
    });

    expect(
      await screen.findByRole('button', { name: /Download UKC Change Entry PDF/i })
    ).toBeEnabled();
  });

  it('offers static UKC packet PDFs only for UKC trials', async () => {
    const staticReports = [
      {
        label: /Download UKC Element Judges Book PDF/i,
        reportId: 'ukc-nosework-judges-book-element',
      },
      {
        label: /Download UKC Handler Discrimination Judges Book PDF/i,
        reportId: 'ukc-nosework-judges-book-handler-discrimination',
      },
      {
        label: /Download UKC Trial Score Sheet PDF/i,
        reportId: 'ukc-nosework-trial-score-sheet',
      },
    ] as const;

    mockReportState.trialOneRegistryId = 'UKC';

    for (const staticReport of staticReports) {
      const { unmount } = render(<ReportsPage />, {
        initialRoute: `/shows/show-1/reports?report=${staticReport.reportId}&trialId=trial-1`,
      });

      expect(await screen.findByRole('button', { name: staticReport.label })).toBeEnabled();
      unmount();
    }

    mockReportState.trialOneRegistryId = 'AKC';

    for (const staticReport of staticReports) {
      const { unmount } = render(<ReportsPage />, {
        initialRoute: `/shows/show-1/reports?report=${staticReport.reportId}&trialId=trial-1`,
      });

      // Print is hidden for download-only registry forms, so it cannot be
      // the settle point here. The preview always mounts.
      await screen.findByTestId('report-preview');
      expect(screen.queryByRole('button', { name: staticReport.label })).toBeNull();
      unmount();
    }
  });

  it('offers ASCA packet PDFs only for ASCA trials', async () => {
    const ascaReports = [
      {
        label: /Download ASCA Entry Form PDF/i,
        reportId: 'asca-scent-detection-entry-form',
      },
      {
        label: /Download ASCA Trial Report PDF/i,
        reportId: 'asca-scent-detection-trial-report',
      },
      {
        label: /Download ASCA Trial Roster PDF/i,
        reportId: 'asca-scent-detection-trial-roster',
      },
      {
        label: /Download ASCA Score Sheet PDF/i,
        reportId: 'asca-scent-detection-score-sheet',
      },
      {
        label: /Download ASCA Gross Receipts PDF/i,
        reportId: 'asca-scent-detection-gross-receipts',
      },
      {
        label: /Download ASCA Post-Event Evaluation PDF/i,
        reportId: 'asca-scent-detection-post-event-evaluation',
      },
    ] as const;

    mockReportState.trialOneRegistryId = 'ASCA';

    for (const ascaReport of ascaReports) {
      const { unmount } = render(<ReportsPage />, {
        initialRoute: `/shows/show-1/reports?report=${ascaReport.reportId}&trialId=trial-1`,
      });

      expect(await screen.findByRole('button', { name: ascaReport.label })).toBeEnabled();
      unmount();
    }

    mockReportState.trialOneRegistryId = 'AKC';

    for (const ascaReport of ascaReports) {
      const { unmount } = render(<ReportsPage />, {
        initialRoute: `/shows/show-1/reports?report=${ascaReport.reportId}&trialId=trial-1`,
      });

      // Print is hidden for download-only registry forms, so it cannot be
      // the settle point here. The preview always mounts.
      await screen.findByTestId('report-preview');
      expect(screen.queryByRole('button', { name: ascaReport.label })).toBeNull();
      unmount();
    }
  });

  it('offers the official AKC certification page PDF when a trial is selected', async () => {
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=judges-certification&trialId=trial-1',
    });

    expect(
      await screen.findByRole('button', { name: /Download AKC Certification Page PDF/i })
    ).toBeEnabled();
  });

  it.each([
    ['judges-certification', /Download AKC Certification Page PDF/i],
    ['akc-judge-report', /Download AKC Judge PDF/i],
    ['trial-chairman-report', /Download AKC Trial Chairman PDF/i],
    ['trial-secretary-report', /Download AKC Trial Secretary PDF/i],
  ])(
    'withholds the %s download and names the class that needs a judge (MYK9-1854)',
    async (report, buttonName) => {
      mockReportState.classOneUnjudged = true;
      render(<ReportsPage />, {
        initialRoute: `/shows/show-1/reports?report=${report}&trialId=trial-1`,
      });

      expect(await screen.findByRole('button', { name: buttonName })).toBeDisabled();
      expect(
        screen.getByText(
          /These classes need a judge before you can print this form: Buried Novice\./
        )
      ).toBeInTheDocument();
    }
  );

  it('refuses Print on an official AKC form with the same message (MYK9-1854)', async () => {
    mockReportState.classOneUnjudged = true;
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=trial-chairman-report&trialId=trial-1',
    });

    await userEvent.click(screen.getByRole('button', { name: /^Print/ }));

    expect(toastSpy.called).toHaveBeenCalledWith(
      expect.stringContaining(
        'These classes need a judge before you can print this form: Buried Novice.'
      )
    );
  });

  it('offers the official AKC transfer form PDF when a dog and class are selected', async () => {
    render(<ReportsPage />, {
      initialRoute:
        '/shows/show-1/reports?report=akc-scent-work-transfer-form&trialId=trial-1&classId=class-1&dogId=dog-1',
    });

    expect(
      await screen.findByRole('button', { name: /Download AKC Transfer Form PDF/i })
    ).toBeEnabled();
  });

  it('resets stale class scope when the trial changes', async () => {
    const user = userEvent.setup();

    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=result-catalog&trialId=trial-1&classId=class-1',
    });

    expect(screen.getByTestId('report-preview')).toHaveAttribute('data-class-id', 'class-1');

    const trialSelect = screen.getByRole('combobox', { name: /^trial$/i });
    await user.click(trialSelect);
    await user.click(await screen.findByRole('option', { name: /Trial 2/ }));

    await waitFor(() =>
      expect(screen.getByTestId('report-preview')).toHaveAttribute('data-trial-id', 'trial-2')
    );
    expect(screen.getByTestId('report-preview')).toHaveAttribute('data-class-id', 'all');
    // 30s timeout: this is a real behavioral test (not a perf budget) that is
    // userEvent-heavy and slow under full-suite/CI load — the default 10s trips
    // on a loaded runner even though it passes comfortably in isolation.
  }, 30000);
});

describe('resolveInitialReportId', () => {
  it('returns the default report when no query param is provided', () => {
    expect(resolveInitialReportId(null)).toBe('check-in-sheet');
  });

  it('returns the default report when query param is empty', () => {
    expect(resolveInitialReportId('')).toBe('check-in-sheet');
  });

  it('returns the requested report when it exists and is enabled', () => {
    expect(resolveInitialReportId('judge-supply-checklist')).toBe('judge-supply-checklist');
  });

  it('accepts a result catalog deep link for judge signature routing', () => {
    expect(resolveInitialReportId('result-catalog')).toBe('result-catalog');
  });

  it('falls back to default when the report id is unknown', () => {
    expect(resolveInitialReportId('not-a-real-report')).toBe('check-in-sheet');
  });
});

describe('resolveInitialReportScope', () => {
  beforeEach(() => {
    resetMockState();
  });

  it('uses all scopes when no query params are provided', () => {
    expect(resolveInitialReportScope(new URLSearchParams())).toEqual({
      trialId: 'all',
      classId: 'all',
      dogId: 'all',
    });
  });

  it('keeps trial, class, and dog deep-link params', () => {
    const params = new URLSearchParams({
      trialId: 'trial-1',
      classId: 'class-1',
      dogId: 'dog-1',
    });

    expect(resolveInitialReportScope(params)).toEqual({
      trialId: 'trial-1',
      classId: 'class-1',
      dogId: 'dog-1',
    });
  });

  describe('data that is not current', () => {
    // Each of these fails against the pre-fix page, where the official-PDF gate
    // was `isLoading || isError || ...` and Print only checked the iframe.
    it('does not offer a registry PDF download when the entries could not be fetched', async () => {
      mockReportState.dataState = 'unavailable';

      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=trial-secretary-report&trialId=trial-1',
      });

      const download = await screen.findByRole('button', { name: /Download .*PDF/i });
      expect(download).toBeDisabled();
    });

    it('does not offer a registry PDF download while the newly picked trial is still loading', async () => {
      mockReportState.dataState = 'stale';

      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=trial-secretary-report&trialId=trial-1',
      });

      const download = await screen.findByRole('button', { name: /Download .*PDF/i });
      expect(download).toBeDisabled();
    });

    it('refuses to print, and says why, when there is no connection', async () => {
      mockReportState.dataState = 'unavailable';
      const user = userEvent.setup();

      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });

      await user.click(screen.getByRole('button', { name: /^print$/i }));

      expect(toastSpy.called).toHaveBeenCalledWith(
        expect.stringMatching(/No connection, so the entries could not be checked/i)
      );
    });

    it('names the trial that is still loading rather than blaming the report', async () => {
      mockReportState.dataState = 'stale';
      const user = userEvent.setup();

      render(<ReportsPage />, { initialRoute: '/shows/show-1/reports' });

      await user.click(screen.getByRole('button', { name: /^print$/i }));

      expect(toastSpy.called).toHaveBeenCalledWith(
        expect.stringMatching(/Still loading the trial you just picked/i)
      );
    });
  });

  describe('download-only registry forms', () => {
    it('hides Print, because there is no HTML page to send to a printer', async () => {
      render(<ReportsPage />, {
        initialRoute:
          '/shows/show-1/reports?report=asca-scent-detection-trial-roster&trialId=trial-1',
      });

      await screen.findByTestId('report-preview');

      expect(screen.queryByRole('button', { name: /^print$/i })).toBeNull();
    });
  });

  describe('a disabled download says why in a sentence', () => {
    it('keeps the action on the button and puts the requirement beside it', async () => {
      render(<ReportsPage />, {
        initialRoute: '/shows/show-1/reports?report=trial-secretary-report',
      });

      // Pre-fix this button was LABELLED "Select trial for official PDF" -- an
      // instruction printed on a control that cannot be pressed.
      const download = await screen.findByRole('button', {
        name: /Download AKC Trial Secretary PDF/i,
      });
      expect(download).toBeDisabled();
      expect(screen.getByText(/Pick a trial above to enable this/i)).toBeInTheDocument();
    });
  });
});

describe('ReportsPage one-trial forms (MYK9-3808)', () => {
  beforeEach(() => {
    resetMockState();
  });

  const trial = () => screen.getByRole('combobox', { name: 'Trial' });
  const ascaRoute = '/shows/show-1/reports?report=asca-scent-detection-trial-report';
  const download = () => screen.findByRole('button', { name: /Download ASCA Trial Report PDF/i });

  it('takes the only trial that fits the form, so Download is ready', async () => {
    mockReportState.trialOneRegistryId = 'ASCA';
    mockReportState.trialTwoRegistryId = 'AKC';
    render(<ReportsPage />, { initialRoute: ascaRoute });

    expect(trial()).toHaveTextContent('Trial 1');
    expect(await download()).toBeEnabled();
    await userEvent.click(trial());
    expect(screen.queryByRole('option', { name: 'All Trials' })).toBeNull();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('asks for a trial when several fit, and offers no All Trials', async () => {
    mockReportState.trialOneRegistryId = 'ASCA';
    mockReportState.trialTwoRegistryId = 'ASCA';
    render(<ReportsPage />, { initialRoute: ascaRoute });

    expect(trial()).toHaveTextContent('Pick a trial');
    expect(await download()).toBeDisabled();
    await userEvent.click(trial());
    expect(screen.queryByRole('option', { name: 'All Trials' })).toBeNull();
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('does not leave a whole-show report limited to the trial picked for a form', async () => {
    mockReportState.trialOneRegistryId = 'ASCA';
    mockReportState.trialTwoRegistryId = 'ASCA';
    render(<ReportsPage />, { initialRoute: `${ascaRoute}&trialId=trial-2` });
    expect(trial()).toHaveTextContent('Trial 2');

    const card = screen
      .getAllByTestId('report-card')
      .find(c => c.getAttribute('data-report-id') === 'show-catalog')!;
    await userEvent.click(within(card).getAllByRole('button')[0]!);

    expect(trial()).toHaveTextContent('All Trials');
    expect(screen.getByTestId('report-preview')).toHaveAttribute('data-trial-id', 'all');
  });

  it('keeps a UKC Trial Report button, asking for a trial, when several fit', async () => {
    mockReportState.trialOneRegistryId = 'UKC';
    mockReportState.trialTwoRegistryId = 'UKC';
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=ukc-nosework-trial-report',
    });

    expect(
      await screen.findByRole('button', { name: /Download UKC Trial Report PDF/i })
    ).toBeDisabled();
    expect(screen.getByText('Pick a trial above to enable this.')).toBeInTheDocument();
  });

  it('drops the only trial, once a class was picked under it, on the way out', async () => {
    mockReportState.trialTwoRegistryId = 'UKC';
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=akc-scent-work-transfer-form',
    });
    expect(trial()).toHaveTextContent('Trial 1');
    await userEvent.click(screen.getByRole('combobox', { name: 'Class' }));
    await userEvent.click(await screen.findByRole('option', { name: /Buried/ }));

    const card = screen
      .getAllByTestId('report-card')
      .find(c => c.getAttribute('data-report-id') === 'check-in-sheet')!;
    await userEvent.click(within(card).getAllByRole('button')[0]!);

    expect(trial()).toHaveTextContent('All Trials');
    expect(screen.getByTestId('report-preview')).toHaveAttribute('data-class-id', 'all');
  });

  const card = (id: string) =>
    screen.queryAllByTestId('report-card').find(c => c.getAttribute('data-report-id') === id);
  const open = async (id: string) => {
    await userEvent.click(within(card(id)!).getAllByRole('button')[0]!);
  };

  it("keeps the other registries' reports listed after a trial is picked for a form", async () => {
    mockReportState.trialOneRegistryId = 'UKC';
    mockReportState.trialTwoRegistryId = 'AKC';
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=ukc-nosework-judges-book-element&trialId=trial-1',
    });

    expect(card('trial-secretary-report')).toBeDefined();
    await open('trial-secretary-report');
    expect(screen.getByTestId('report-preview')).toHaveAttribute('data-trial-id', 'trial-2');
  });

  it('drops a picked trial when the next form belongs to another registry', async () => {
    mockReportState.trialOneRegistryId = 'UKC';
    mockReportState.trialTwoRegistryId = 'ASCA';
    render(<ReportsPage />, {
      initialRoute: '/shows/show-1/reports?report=ukc-nosework-judges-book-element&trialId=trial-1',
    });
    expect(trial()).toHaveTextContent('Trial 1');

    // Collapsed under More reports, so open it before looking for the card.
    if (!card('asca-scent-detection-score-sheet')) {
      await userEvent.click(screen.getByRole('button', { name: /more reports/i }));
    }
    await open('asca-scent-detection-score-sheet');

    expect(trial()).toHaveTextContent('Trial 2');
    expect(await screen.findByRole('button', { name: /Download ASCA Score Sheet/i })).toBeEnabled();
  });
});
