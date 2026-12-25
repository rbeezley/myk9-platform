// apps/myk9show/src/pages/secretary/__tests__/ResultsSubmissionPage.test.tsx

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { Routes, Route } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { SENT_FILE_TEXT } from '@/features/show-closeout/submissionTimes';
import ResultsSubmissionPage from '../ResultsSubmissionPage';
import {
  makeAKCSubmissionData,
  makeHistoryRow,
  type SubmissionHistoryRow,
} from './ResultsSubmissionPage.test.fixtures';
import type { AKCSubmissionData } from '@myk9/secretary';

// ---------------------------------------------------------------------------
// Hoisted mock state
// ---------------------------------------------------------------------------

const mockHistoryData = vi.hoisted(() => ({
  rows: [] as SubmissionHistoryRow[],
  isLoading: false,
  updatedAt: 1,
}));

const mockAKCData = vi.hoisted(() => ({
  data: null as AKCSubmissionData | null,
  isLoading: false,
  isError: false,
  isSuccess: true,
}));

const mockShowState = vi.hoisted(() => ({
  isLoaded: true,
  organization: 'AKC',
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: (showId: string | undefined) => ({
    show:
      showId && mockShowState.isLoaded
        ? { id: showId, name: 'Spring Scent Trial', organization: mockShowState.organization }
        : null,
  }),
}));

vi.mock('@myk9/secretary', async () => {
  const actual = await vi.importActual<typeof import('@myk9/secretary')>('@myk9/secretary');
  return {
    ...actual,
    listFormatters: () => [
      {
        organization: 'AKC',
        sportType: 'scent_work',
        submissionEmail: 'eresults@akc.org',
        formatXml: () => '<?xml version="1.0"?><sender xmlns="http://www.akc.org"></sender>',
      },
    ],
    AKCScentWorkFormatter: {
      organization: 'AKC',
      sportType: 'scent_work',
      submissionEmail: 'eresults@akc.org',
      // The show name is in the file so a test can tell which read it was built from.
      formatXml: (data: AKCSubmissionData) =>
        `<?xml version="1.0"?><sender xmlns="http://www.akc.org" show="${data.show?.name}"></sender>`,
    },
  };
});

// What Send's own read returns. By default, the same data the page is showing.
const mockFreshRead = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useAKCSubmissionData', () => ({
  useAKCSubmissionData: () => mockAKCData,
  useReadAKCSubmissionData: () => mockFreshRead,
}));

const mockMutate = vi.hoisted(() => vi.fn());
// `mutateAsync` MUST be here. The page awaits it after a successful send to
// record the submission, and a mock without it made that call throw a
// TypeError that the surrounding `catch` swallowed -- so every test passed
// while the record path never ran, and deleting it would not have failed one.
const mockMutateAsync = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useResultSubmission: () => ({
    mutate: mockMutate,
    mutateAsync: mockMutateAsync,
    isPending: false,
    isError: false,
  }),
  useResultSubmissions: () => ({
    data: mockHistoryData.rows,
    isLoading: mockHistoryData.isLoading,
    dataUpdatedAt: mockHistoryData.updatedAt,
  }),
  useWithdrawResultSubmission: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const mockScoreChanges = vi.hoisted(() => vi.fn(async () => new Map<string, string>()));
vi.mock('@/services/database/entries/scoreAudit', () => ({
  getFileScoreChangesSince: mockScoreChanges,
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { subscribe: () => () => {} },
}));

const mockSchedule = vi.hoisted(() => ({
  hasConfirmedSnapshot: true,
  trials: [
    { id: 't-akc', showId: 'show-1', registryId: 'AKC' },
    { id: 't-ukc', showId: 'show-1', registryId: 'UKC' },
  ],
  trialClasses: { 't-akc': [{ id: 'class-akc' }], 't-ukc': [{ id: 'class-ukc' }] },
}));
vi.mock('../useShowDeskScheduleRead', () => ({ useShowDeskScheduleRead: () => mockSchedule }));
const mockUnsynced = vi.hoisted(() => vi.fn(async () => false));
vi.mock('@/features/results-tab/useClassUnsyncedScores', () => ({
  classHasUnsyncedScores: mockUnsynced,
}));

const mockClubFlag = vi.hoisted(() => ({ isTestClub: false, isPending: false }));
vi.mock('../ResultsSubmissionPage/useShowClubIsTest', () => ({
  useShowClubIsTest: () => mockClubFlag,
}));
const mockInvoke = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    functions: {
      invoke: mockInvoke,
    },
  },
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderPage() {
  return render(
    <Routes>
      <Route path="/shows/:id/*" element={<ResultsSubmissionPage />} />
    </Routes>,
    { initialRoute: '/shows/show-1/submit-results' }
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ResultsSubmissionPage', () => {
  beforeEach(() => {
    mockHistoryData.rows = [];
    mockHistoryData.updatedAt = 1;
    mockSchedule.hasConfirmedSnapshot = true;
    mockUnsynced.mockReset();
    mockUnsynced.mockResolvedValue(false);
    mockScoreChanges.mockReset();
    mockScoreChanges.mockResolvedValue(new Map());
    mockClubFlag.isTestClub = false;
    mockClubFlag.isPending = false;
    mockAKCData.data = null;
    mockAKCData.isLoading = false;
    mockAKCData.isError = false;
    mockAKCData.isSuccess = true;
    mockShowState.isLoaded = true;
    mockShowState.organization = 'AKC';
    mockInvoke.mockResolvedValue({ data: { success: true }, error: null });
    vi.clearAllMocks();
    mockFreshRead.mockReset();
    mockFreshRead.mockImplementation(async () => mockAKCData.data);
  });

  it('renders the page heading matching the nav label ("Submit Results")', async () => {
    renderPage();
    // Heading text must match the nav tab / route / Show Desk card, which all say
    // "Submit Results" — not the old standalone "Results Submission".
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Submit Results' })).toBeInTheDocument()
    );
    expect(screen.queryByText('Results Submission')).not.toBeInTheDocument();
  });

  it('renders the organization selector', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('org-selector')).toBeInTheDocument());
  });

  it('renders the XML preview area', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('xml-preview')).toBeInTheDocument());
  });

  describe('while the AKC file is not read (MYK9-2735)', () => {
    it('disables Download, Send and Record while the fresh read is loading', async () => {
      mockAKCData.data = null;
      mockAKCData.isLoading = true;
      renderPage();
      expect((await screen.findAllByText('Fetching show data...')).length).toBeGreaterThan(0);
      expect(screen.getByTestId('download-btn')).toBeDisabled();
      expect(screen.getByRole('button', { name: /Send to AKC/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Mark as submitted/i })).toBeDisabled();
    });

    it('shows the read error and keeps the actions disabled when the read failed', async () => {
      mockAKCData.data = null;
      mockAKCData.isLoading = false;
      mockAKCData.isError = true;
      renderPage();
      expect(await screen.findByTestId('submission-summary-unavailable')).toBeInTheDocument();
      expect(screen.getByTestId('download-btn')).toBeDisabled();
      expect(screen.getByRole('button', { name: /Send to AKC/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Mark as submitted/i })).toBeDisabled();
    });
  });

  it('renders the Download XML button', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('download-btn')).toBeInTheDocument());
  });

  it('renders the Send to AKC button', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('send-btn')).toBeInTheDocument());
  });

  it('shows no pre-flight warning when no entries are missing AKC numbers', async () => {
    mockAKCData.data = makeAKCSubmissionData();

    renderPage();
    await waitFor(() => expect(screen.queryByTestId('preflight-warning')).not.toBeInTheDocument());
  });

  it('shows pre-flight warning when entries are missing AKC registration numbers', async () => {
    mockAKCData.data = makeAKCSubmissionData({ entries: [{ registrationNumber: null }] });

    renderPage();
    await waitFor(() => expect(screen.getByTestId('preflight-warning')).toBeInTheDocument());
    const warning = screen.getByTestId('preflight-warning');
    expect(warning.textContent).toContain('1');
    // Theme-aware via semantic token: uses warning token that adapts in dark mode.
    expect(warning.className).toContain('bg-warning/10');
    expect(warning.className).toContain('text-warning');
    expect(warning).toHaveAttribute('role', 'alert');
    expect(warning).not.toHaveTextContent('akcDogRegnum');
    expect(screen.getByTestId('send-disabled-reason')).toHaveTextContent(
      '1 entry needs AKC registration number before sending.'
    );
    expect(screen.getByTestId('download-btn')).toHaveTextContent('Download draft XML');
  });

  it('blocks sending to AKC when entries are missing registration numbers', async () => {
    mockAKCData.data = makeAKCSubmissionData({ entries: [{ registrationNumber: null }] });

    renderPage();

    expect(await screen.findByTestId('preflight-warning')).toBeInTheDocument();
    expect(screen.getByTestId('send-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('send-btn'));

    expect(screen.queryByTestId('send-confirm-dialog')).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  // MYK9-323 — an entry left at the `result_status` default would be reported
  // to AKC as NQ. That is a permanent record against a real dog, so it blocks
  // sending exactly the way a missing registration number does.
  it('blocks sending to AKC while any entry has no result recorded', async () => {
    mockAKCData.data = makeAKCSubmissionData({
      entries: [{ resultStatus: 'qualified' }, { armbandNumber: 102, resultStatus: 'pending' }],
    });

    renderPage();

    expect(await screen.findByTestId('preflight-unscored')).toHaveTextContent(
      /would be submitted as NQ/
    );
    expect(screen.getByTestId('send-disabled-reason')).toHaveTextContent(
      '1 entry has no result recorded yet.'
    );
    expect(screen.getByTestId('send-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('send-btn'));

    expect(screen.queryByTestId('send-confirm-dialog')).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();
    // The draft is still downloadable so the secretary can find the gaps.
    expect(screen.getByTestId('download-btn')).toHaveTextContent('Download draft XML');
  });

  // MYK9-977 — a missing armband used to be sent as catalog number 0. It now
  // blocks sending, like any other entry AKC cannot be told the truth about.
  it('blocks sending to AKC while any entry has no armband number', async () => {
    mockAKCData.data = makeAKCSubmissionData({ entries: [{ armbandNumber: null }] });

    renderPage();

    expect(await screen.findByTestId('preflight-missing-armband')).toHaveTextContent(
      '1 entry has no armband number.'
    );
    expect(screen.getByTestId('preflight-armband-row')).toHaveTextContent(
      '1 entry has no armband number'
    );
    expect(screen.getByTestId('send-disabled-reason')).toHaveTextContent(
      '1 entry has no armband number.'
    );
    expect(screen.getByTestId('send-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('send-btn'));
    expect(screen.queryByTestId('send-confirm-dialog')).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('shows the armband row as passing when every entry has an armband', async () => {
    mockAKCData.data = makeAKCSubmissionData();

    renderPage();

    expect(await screen.findByTestId('preflight-armband-row')).toHaveTextContent(
      'Every entry has an armband number'
    );
    expect(screen.queryByTestId('preflight-missing-armband')).not.toBeInTheDocument();
  });

  // MYK9-547 — a class AKC has no code for (here: a Detective class whose
  // element/level were written as the literal 'Unknown' by the show wizard)
  // used to be submitted as Novice A. It now blocks, and unlike every other
  // blocker there is no draft either, because the formatter refuses to build
  // one. Deleting `unmappableAKCClasses.length === 0` from the `xmlPreview`
  // guard makes the Download button reappear and turns this test red.
  it('blocks sending, offers no draft, and names the class when a class has no AKC class code', async () => {
    mockAKCData.data = makeAKCSubmissionData({
      entries: [{ className: 'Detective', element: 'Unknown', level: 'Unknown', section: null }],
    });

    renderPage();

    const reason = await screen.findByTestId('send-disabled-reason');
    // Names the class AND the values stored on it — the secretary cannot see
    // element/level/section anywhere else, they are read-only on the class form.
    expect(reason).toHaveTextContent(
      'One class is not set up as an AKC class: Detective (element "Unknown", level "Unknown").'
    );
    expect(screen.getByTestId('send-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('send-btn'));
    expect(screen.queryByTestId('send-confirm-dialog')).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();

    // THE mutation guard: no file was built, so no download is offered. A
    // disabled "Download draft XML" would promise a draft that does not exist.
    expect(screen.queryByTestId('download-btn')).not.toBeInTheDocument();

    // The checklist says what to do next, naming the real surfaces.
    const checklist = screen.getByTestId('submission-checklist');
    expect(checklist).toHaveTextContent(
      /Delete this class, then add it again: go to Classes, choose Add Classes, then pick the AKC template under Select Template and tick the class under Select Classes/
    );
    // Stated once. The verdict row names the blocker, the class-setup row
    // carries the remedy, and the details row is suppressed so one fact does
    // not fill three of five rows.
    expect(checklist.textContent?.match(/Delete this class/g)).toHaveLength(1);

    // The XML disclosure must not invite a preview of a file that was never built.
    expect(screen.getByTestId('xml-preview')).toHaveAttribute(
      'placeholder',
      'No file can be prepared while a class is not set up as an AKC class. See the checklist above.'
    );
  });

  // MYK9-547 round 2 — `handleSend` guarded on `!xmlPreview` before checking
  // the blocker, and an unmappable class is the one blocker that empties the
  // preview, so the branch was dead: the secretary got silence. Reachable when
  // the query refetches behind an already-open confirm dialog.
  it('names the unmappable class in the send error when the data changes behind an open dialog', async () => {
    mockAKCData.data = makeAKCSubmissionData();
    // A FRESH element each time: React bails out of re-rendering a subtree
    // handed back the referentially identical element, so reusing one would
    // leave the page showing the old data and pass for the wrong reason.
    const routes = () => (
      <Routes>
        <Route path="/shows/:id/*" element={<ResultsSubmissionPage />} />
      </Routes>
    );
    const { rerender } = render(routes(), { initialRoute: '/shows/show-1/submit-results' });

    fireEvent.click(await screen.findByTestId('send-btn'));
    // MYK9-2095: the dialog names the address the send function emails.
    expect(await screen.findByTestId('send-confirm-dialog')).toHaveTextContent(
      'This emails the XML file to AKC at eresults@akc.org'
    );

    mockAKCData.data = makeAKCSubmissionData({
      entries: [{ className: 'Detective', element: 'Unknown', level: 'Unknown', section: null }],
    });
    rerender(routes());

    fireEvent.click(screen.getByTestId('send-confirm-btn'));

    expect(await screen.findByTestId('send-error')).toHaveTextContent(
      'One or more classes are not set up as AKC classes, so no file can be prepared.'
    );
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('keeps every class-setup check green for a well-formed Detective class', async () => {
    // The real shape: standalone element, level NULL coalesced to ''.
    mockAKCData.data = makeAKCSubmissionData({
      entries: [{ className: 'Detective', element: 'Detective', level: '', section: null }],
    });

    renderPage();

    await waitFor(() => expect(screen.getByTestId('submission-checklist')).toBeInTheDocument());
    expect(screen.getByTestId('submission-checklist')).toHaveTextContent(
      'Every class is set up as an AKC class'
    );
    expect(screen.getByTestId('download-btn')).toBeInTheDocument();
    expect(screen.getByTestId('send-btn')).not.toBeDisabled();
  });

  // Found by Codex review on this change. `useAKCSubmissionData` applies no
  // lifecycle filter, so drafts and moved-away rows reach the page. They go in
  // no AKC file, so they must not block a submission they were never part of.
  it('does not let a row that never competed block the submission', async () => {
    mockAKCData.data = makeAKCSubmissionData({
      entries: [
        { resultStatus: 'qualified' },
        // Never paid for, and moved to another class: neither ran here.
        { armbandNumber: 102, entryStatus: 'promotion-expired', resultStatus: 'pending' },
        {
          armbandNumber: 103,
          entryStatus: 'moved',
          resultStatus: 'pending',
          registrationNumber: null,
        },
      ],
    });

    renderPage();

    const sendBtn = await screen.findByTestId('send-btn');
    expect(sendBtn).toBeEnabled();
    expect(screen.queryByTestId('preflight-warning')).not.toBeInTheDocument();
    // The count the secretary is asked to confirm counts only what ships.
    fireEvent.click(sendBtn);
    expect(await screen.findByTestId('send-confirm-dialog')).toHaveTextContent(
      '1 entries will be included.'
    );
  });

  describe('test club (MYK9-2567)', () => {
    const SENTENCE =
      'This is a practice club, so results are not sent to AKC. Download the file to see what would be sent.';

    it('offers no Send, says why, and keeps Download and Mark as submitted', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockClubFlag.isTestClub = true;

      renderPage();

      expect(await screen.findByTestId('test-club-notice')).toHaveTextContent(SENTENCE);
      expect(screen.queryByTestId('send-btn')).not.toBeInTheDocument();
      expect(screen.getByTestId('download-btn')).not.toBeDisabled();
      expect(screen.getByTestId('mark-submitted-btn')).not.toBeDisabled();
      expect(screen.queryByTestId('action-help')).not.toBeInTheDocument();
    });

    it('keeps a manual registry help line visible while the club lookup is pending', async () => {
      mockShowState.organization = 'UKC';
      mockClubFlag.isPending = true;

      renderPage();

      expect(await screen.findByTestId('action-help')).toHaveTextContent('official process');
    });

    it('keeps Send hidden while the club lookup is still loading', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockClubFlag.isPending = true;

      renderPage();

      await screen.findByTestId('download-btn');
      expect(screen.queryByTestId('send-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('test-club-notice')).not.toBeInTheDocument();
    });

    it('leaves an ordinary club unchanged: Send shown, no notice', async () => {
      mockAKCData.data = makeAKCSubmissionData();

      renderPage();

      expect(await screen.findByTestId('send-btn')).toBeInTheDocument();
      expect(screen.queryByTestId('test-club-notice')).not.toBeInTheDocument();
    });

    it('shows the same sentence when the server refuses a send from an older state', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockInvoke.mockResolvedValue({
        data: null,
        error: {
          context: {
            clone: () => ({ json: async () => ({ error: 'refused', code: 'test_club_not_sent' }) }),
          },
        },
      });

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));

      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    });
  });

  it('"Send to AKC" calls supabase.functions.invoke with send-results', async () => {
    mockAKCData.data = makeAKCSubmissionData();

    renderPage();
    const sendBtn = await screen.findByTestId('send-btn');
    fireEvent.click(sendBtn);

    // Confirm dialog appears first
    const confirmBtn = await screen.findByTestId('send-confirm-btn');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        'send-results',
        expect.objectContaining({
          body: expect.objectContaining({
            organization: 'AKC',
            sportType: 'scent_work',
            // Server derives cc/reply-to from the show record; the client only
            // sends showId so the edge function can authorize + resolve it.
            showId: 'show-1',
          }),
        })
      );
    });
  });

  it('shows empty submission history message when no history exists', async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getByText('No submissions recorded for this show.')).toBeInTheDocument()
    );
  });

  it('renders submission history table when rows exist', async () => {
    mockHistoryData.rows = [makeHistoryRow()];

    renderPage();
    await waitFor(() => expect(screen.getByTestId('history-table')).toBeInTheDocument());
  });

  it('presents sent history as an honest emailed badge', async () => {
    mockHistoryData.rows = [makeHistoryRow()];

    renderPage();
    expect(await screen.findByText('Emailed')).toBeInTheDocument();
  });

  it('wraps the history table so it can scroll horizontally on narrow screens', async () => {
    mockHistoryData.rows = [makeHistoryRow()];

    renderPage();
    const table = await screen.findByTestId('history-table');
    expect(table.closest('.overflow-x-auto')).not.toBeNull();
  });

  /**
   * The confirm re-score found these three paths had NO coverage at all: the
   * test mock omitted `mutateAsync`, so the awaited record call threw a
   * TypeError that the surrounding catch swallowed. Every test passed while the
   * path never ran, and deleting the whole block would not have failed one.
   */
  describe('a send must not become a second filing (audit A1/A2/C2)', () => {
    it('blocks the send entirely when the show has no entries', async () => {
      // An empty results file is still valid XML, so `xmlPreview` was non-empty
      // and Send stayed enabled -- it would have emailed an empty submission to
      // the registry. Meanwhile the harmless bookkeeping button was correctly
      // disabled. The asymmetry was backwards.
      mockAKCData.data = makeAKCSubmissionData({ entries: [] });

      renderPage();

      expect(await screen.findByTestId('send-btn')).toBeDisabled();
    });

    it('warns in the confirm dialog that these results were already sent', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));

      const dialog = await screen.findByTestId('send-confirm-dialog');
      expect(dialog).toHaveTextContent(/already sent/i);
      expect(dialog).toHaveTextContent(/sending again files a second time/i);
    });

    it('says scores changed, from the shared check, and words the confirm as a deliberate resend', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockScoreChanges.mockResolvedValue(new Map([['class-akc', '2026-05-10T13:00:00Z']]));

      renderPage();
      await waitFor(() =>
        expect(screen.getByTestId('scores-changed-notice')).toHaveTextContent(
          `${SENT_FILE_TEXT.changed} Send the corrected results.`
        )
      );
      fireEvent.click(await screen.findByTestId('send-btn'));

      const dialog = await screen.findByTestId('send-confirm-dialog');
      expect(dialog).toHaveTextContent(/The first stays on record/i);
      expect(dialog).not.toHaveTextContent(/files a second time/i);
      expect(screen.getByTestId('send-confirm-btn')).toBeInTheDocument();
    });

    it('hides the notice while a send is in flight and after it succeeds', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockScoreChanges.mockResolvedValue(new Map([['class-akc', '2026-05-10T13:00:00Z']]));
      let finish: (value: { data: unknown; error: null }) => void = () => {};
      mockInvoke.mockReturnValue(new Promise(done => (finish = done)));

      renderPage();
      await waitFor(() =>
        expect(screen.getByTestId('scores-changed-notice')).toHaveTextContent(
          SENT_FILE_TEXT.changed
        )
      );
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));
      await waitFor(() => expect(screen.queryByTestId('scores-changed-notice')).toBeNull());

      finish({ data: { success: true }, error: null });
      await screen.findByText(/sent successfully/i);
      expect(screen.queryByTestId('scores-changed-notice')).toBeNull();
    });

    it('shows a change made after the send once the send records have refetched', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockScoreChanges.mockResolvedValue(new Map([['class-akc', '2026-05-10T13:00:00Z']]));
      mockInvoke.mockResolvedValue({ data: { success: true }, error: null });

      const view = renderPage();
      await screen.findByTestId('scores-changed-notice');
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));
      await screen.findByText(/sent successfully/i);
      expect(screen.queryByTestId('scores-changed-notice')).toBeNull();

      // The records refetch with the new send, and a judge corrects a score after it.
      mockHistoryData.rows = [
        makeHistoryRow({
          organization: 'AKC',
          status: 'sent',
          submitted_at: '2026-05-11T10:00:00Z',
        }),
      ];
      mockHistoryData.updatedAt = 2;
      mockScoreChanges.mockResolvedValue(new Map([['class-akc', '2026-05-11T11:00:00Z']]));
      view.rerender(
        <Routes>
          <Route path="/shows/:id/*" element={<ResultsSubmissionPage />} />
        </Routes>
      );
      await waitFor(() =>
        expect(screen.getByTestId('scores-changed-notice')).toHaveTextContent(
          SENT_FILE_TEXT.changed
        )
      );

      // A second send from the same page hides the stale answer again until its records land.
      let finish: (value: { data: unknown; error: null }) => void = () => {};
      mockInvoke.mockReturnValue(new Promise(done => (finish = done)));
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));
      await waitFor(() => expect(screen.queryByTestId('scores-changed-notice')).toBeNull());
      finish({ data: { success: true }, error: null });
      await screen.findByText(/sent successfully/i);
      expect(screen.queryByTestId('scores-changed-notice')).toBeNull();
    });

    it('does not flag the AKC send for a change in UKC classes only', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockScoreChanges.mockResolvedValue(new Map([['class-ukc', '2026-05-10T13:00:00Z']]));

      renderPage();
      await waitFor(() => expect(mockScoreChanges).toHaveBeenCalled());
      await screen.findByTestId('send-btn');
      await waitFor(() => expect(screen.queryByTestId('scores-changed-notice')).toBeNull());
    });

    it('does not read as current while the schedule has not loaded', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockSchedule.hasConfirmedSnapshot = false;

      renderPage();
      await screen.findByTestId('send-btn');
      expect(mockScoreChanges).not.toHaveBeenCalled();
      expect(mockUnsynced).not.toHaveBeenCalled();
    });

    it('says it could not check while a score change waits in the queue', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [makeHistoryRow({ organization: 'AKC', status: 'sent' })];
      mockUnsynced.mockResolvedValue(true);

      renderPage();
      await waitFor(() =>
        expect(screen.getByTestId('scores-changed-notice')).toHaveTextContent(
          SENT_FILE_TEXT.unknown
        )
      );
    });

    it('shows no notice, and the plain warning, once the corrected send is on record', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = [
        makeHistoryRow({ id: 'sub-2', status: 'sent', submitted_at: '2026-05-10T14:00:00Z' }),
        makeHistoryRow({ id: 'sub-1', status: 'sent', submitted_at: '2026-05-10T12:00:00Z' }),
      ];
      mockScoreChanges.mockResolvedValue(new Map([['class-akc', '2026-05-10T13:00:00Z']]));

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));

      const dialog = await screen.findByTestId('send-confirm-dialog');
      expect(dialog).toHaveTextContent(/sending again files a second time/i);
      expect(screen.queryByTestId('scores-changed-notice')).toBeNull();
    });

    it('warns when the history could not be read at all', async () => {
      // The ledger is the only thing that answers "did I already submit?", so
      // an unread one has to say so rather than render as "no submissions".
      mockAKCData.data = makeAKCSubmissionData();
      mockHistoryData.rows = undefined as unknown as typeof mockHistoryData.rows;

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));

      expect(await screen.findByTestId('send-confirm-dialog')).toHaveTextContent(
        /couldn.t load this show.s submission history/i
      );
    });

    it('reports a send whose record did not land, instead of claiming success', async () => {
      // The email has already reached the registry at this point. Saying
      // "sent successfully" while the ledger stays empty is what invites the
      // second send.
      mockAKCData.data = makeAKCSubmissionData();
      mockMutateAsync.mockRejectedValueOnce(new Error('rls'));

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));

      expect(await screen.findByText(/couldn.t log them/i)).toBeInTheDocument();
    });

    it('records the submission on a successful send', async () => {
      mockAKCData.data = makeAKCSubmissionData();

      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));

      await waitFor(() => expect(mockMutateAsync).toHaveBeenCalled());
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ organization: 'AKC', status: 'sent' })
      );
    });
  });

  describe('Send reads the results again first (MYK9-3559)', () => {
    async function confirmSend() {
      renderPage();
      fireEvent.click(await screen.findByTestId('send-btn'));
      fireEvent.click(await screen.findByTestId('send-confirm-btn'));
    }

    it('sends and records the file built from the fresh read', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      const fresh = makeAKCSubmissionData();
      mockFreshRead.mockResolvedValue({ ...fresh, show: { ...fresh.show, name: 'Rescored' } });

      await confirmSend();

      await waitFor(() => expect(mockMutateAsync).toHaveBeenCalled());
      const xml = expect.stringContaining('show="Rescored"');
      expect(mockInvoke).toHaveBeenCalledWith('send-results', {
        body: expect.objectContaining({ xml }),
      });
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ xml_payload: xml, status: 'sent' })
      );
    });

    it('sends nothing and says why when the read fails', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockFreshRead.mockRejectedValue(new Error('offline'));

      await confirmSend();

      expect(await screen.findByTestId('send-error')).toHaveTextContent(
        'Nothing was sent, because we could not re-read the results.'
      );
      expect(mockInvoke).not.toHaveBeenCalled();
      expect(mockMutateAsync).not.toHaveBeenCalled();
    });

    it('sends nothing when the fresh read has a blocker the page did not', async () => {
      mockAKCData.data = makeAKCSubmissionData();
      mockFreshRead.mockResolvedValue({ ...makeAKCSubmissionData(), entries: [] });

      await confirmSend();

      expect(await screen.findByTestId('send-error')).toHaveTextContent(
        'Nothing was sent. There are no entries to send.'
      );
      expect(mockInvoke).not.toHaveBeenCalled();
    });
  });

  it('shows confirmation dialog before sending', async () => {
    mockAKCData.data = makeAKCSubmissionData();

    renderPage();
    const sendBtn = await screen.findByTestId('send-btn');
    fireEvent.click(sendBtn);

    // Dialog appears — invoke NOT called yet
    expect(await screen.findByTestId('send-confirm-dialog')).toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('sends only after confirmation', async () => {
    mockAKCData.data = makeAKCSubmissionData();

    renderPage();
    const sendBtn = await screen.findByTestId('send-btn');
    fireEvent.click(sendBtn);

    const confirmBtn = await screen.findByTestId('send-confirm-btn');
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('send-results', expect.anything()));
  });

  // "Mark as submitted" records a submission filed elsewhere (the org portal).
  // It must read as distinct from "Send", be guarded against a phantom log on
  // the auto-selected formatter, and persist a distinct `submitted` status.
  describe('Mark as submitted (manual record, distinct from Send)', () => {
    // One scored entry, from the shared fixture — an inline copy here drifted
    // into an invented status vocabulary once already (MYK9-323).
    const oneEntry = makeAKCSubmissionData();

    it('contrasts Send vs Mark as submitted in the helper copy', async () => {
      renderPage();
      const help = await screen.findByTestId('action-help');
      expect(help.textContent).toMatch(/emails the file now/i);
      expect(help.textContent).toMatch(/just logs it here/i);
    });

    it('disables Mark as submitted for AKC scent work when no entry data is loaded', async () => {
      mockAKCData.data = null;
      renderPage();
      const markBtn = await screen.findByTestId('mark-submitted-btn');
      expect(markBtn).toBeDisabled();
    });

    it('disables Mark as submitted when AKC scent work has zero entries', async () => {
      mockAKCData.data = {
        ...oneEntry,
        entries: [],
      } as import('@myk9/secretary').AKCSubmissionData;
      renderPage();
      const markBtn = await screen.findByTestId('mark-submitted-btn');
      expect(markBtn).toBeDisabled();
    });

    it('confirms first, then records a distinct `submitted` status (no email)', async () => {
      mockAKCData.data = oneEntry;
      mockMutate.mockImplementationOnce((_input, options) => {
        options?.onSuccess?.();
      });
      renderPage();

      const markBtn = await screen.findByTestId('mark-submitted-btn');
      expect(markBtn).not.toBeDisabled();
      fireEvent.click(markBtn);

      // Confirmation gates the write — nothing recorded yet.
      expect(await screen.findByTestId('mark-confirm-dialog')).toBeInTheDocument();
      expect(mockMutate).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('mark-confirm-btn'));

      await waitFor(() =>
        expect(mockMutate).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'submitted' }),
          expect.objectContaining({
            onError: expect.any(Function),
            onSuccess: expect.any(Function),
          })
        )
      );
      // It records, it does not email.
      expect(mockInvoke).not.toHaveBeenCalled();
      expect(screen.getByTestId('mark-success')).toBeInTheDocument();
    });

    it('says a record can be undone, and an undone one is no prior record (MYK9-2432)', async () => {
      mockAKCData.data = oneEntry;
      mockHistoryData.rows = [
        makeHistoryRow({
          status: 'submitted',
          withdrawn_at: '2026-05-11T12:00:00Z',
          withdrawn_by: 'person-1',
          withdrawn_reason: 'Wrong show',
        }),
      ];
      renderPage();

      fireEvent.click(await screen.findByTestId('mark-submitted-btn'));
      const dialog = await screen.findByTestId('mark-confirm-dialog');
      expect(dialog).toHaveTextContent('You can undo it from Submission History below.');
      expect(dialog).not.toHaveTextContent(/already recorded/i);
      expect(dialog).not.toHaveTextContent(/cannot be undone/i);
    });

    it('does not show success when recording the manual submission fails', async () => {
      mockAKCData.data = oneEntry;
      mockMutate.mockImplementationOnce((_input, options) => {
        options?.onError?.(new Error('insert failed'));
      });

      renderPage();

      fireEvent.click(await screen.findByTestId('mark-submitted-btn'));
      fireEvent.click(await screen.findByTestId('mark-confirm-btn'));

      await waitFor(() => expect(mockMutate).toHaveBeenCalled());
      expect(screen.queryByTestId('mark-success')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(/failed to record/i);
    });

    it('renders a manual record in history as "Marked submitted"', async () => {
      mockHistoryData.rows = [
        {
          id: 'sub-2',
          show_id: 'show-1',
          trial_id: null,
          organization: 'AKC',
          sport_type: 'scent_work',
          submitted_at: '2026-05-11T12:00:00Z',
          submitted_by: null,
          xml_payload: null,
          status: 'submitted',
        },
      ];
      renderPage();
      await waitFor(() => expect(screen.getByText('Marked submitted')).toBeInTheDocument());
    });

    it('shows UKC as a manual closeout path with reports and official guidance links', async () => {
      mockShowState.organization = 'UKC';

      renderPage();

      const trigger = await screen.findByTestId('org-selector');
      expect(trigger).toHaveTextContent('UKC Nosework');
      expect(screen.queryByTestId('send-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('download-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('xml-details')).not.toBeInTheDocument();
      expect(screen.getByTestId('registry-submission-guidance')).toHaveTextContent(
        'UKC Nosework closeout is a paperwork packet'
      );
      expect(screen.getByRole('link', { name: 'Open Reports' })).toHaveAttribute(
        'href',
        '/shows/show-1/reports?report=ukc-nosework-trial-report'
      );
      expect(screen.getByRole('link', { name: /UKC Nosework Forms & Rules/ })).toHaveAttribute(
        'href',
        'https://www.ukcdogs.com/nosework-forms-rules'
      );
    });

    it('updates the default registry when show details load after the first render', async () => {
      mockShowState.isLoaded = false;
      mockShowState.organization = 'UKC';

      const view = renderPage();

      // Before the show record arrives the registry is UNKNOWN, and the
      // selector says so rather than defaulting to AKC -- on a UKC trial that
      // default silently offered AKC guidance and the AKC forms link.
      const selector = await screen.findByTestId('org-selector');
      expect(selector).not.toHaveTextContent('AKC Scent Work');
      expect(selector).toHaveTextContent(/select organization/i);

      mockShowState.isLoaded = true;
      view.rerender(
        <Routes>
          <Route path="/shows/:id/*" element={<ResultsSubmissionPage />} />
        </Routes>
      );

      await waitFor(() =>
        expect(screen.getByTestId('org-selector')).toHaveTextContent('UKC Nosework')
      );
      expect(screen.queryByTestId('send-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('download-btn')).not.toBeInTheDocument();
    });

    it('preserves a manual selector choice when show details load later', async () => {
      mockShowState.isLoaded = false;
      mockShowState.organization = 'UKC';

      const view = renderPage();

      // Same as above: unknown, not AKC.
      const initialSelector = await screen.findByTestId('org-selector');
      expect(initialSelector).not.toHaveTextContent('AKC Scent Work');
      expect(initialSelector).toHaveTextContent(/select organization/i);

      await view.user.click(screen.getByRole('combobox', { name: 'Organization' }));
      await view.user.click(await screen.findByRole('option', { name: 'ASCA Scent Detection' }));

      await waitFor(() =>
        expect(screen.getByTestId('org-selector')).toHaveTextContent('ASCA Scent Detection')
      );

      mockShowState.isLoaded = true;
      view.rerender(
        <Routes>
          <Route path="/shows/:id/*" element={<ResultsSubmissionPage />} />
        </Routes>
      );

      expect(screen.getByTestId('org-selector')).toHaveTextContent('ASCA Scent Detection');
    });

    it('shows ASCA as a manual closeout path and hides unsupported XML actions', async () => {
      mockShowState.organization = 'ASCA';

      renderPage();

      const trigger = await screen.findByTestId('org-selector');
      expect(trigger).toHaveTextContent('ASCA Scent Detection');
      expect(screen.queryByTestId('send-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('download-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('xml-details')).not.toBeInTheDocument();
      expect(screen.getByTestId('submission-summary-manual')).toHaveTextContent(
        'ASCA Scent Detection uses ASCA online results/payment upload'
      );
      expect(
        screen.getByRole('link', { name: /ASCA Online Results and Payment Upload/ })
      ).toHaveAttribute('href', 'https://asca.org/online-event-sanctioning/');
    });

    it('records UKC manual submission history without generating XML or emailing', async () => {
      mockShowState.organization = 'UKC';
      mockMutate.mockImplementationOnce((_input, options) => {
        options?.onSuccess?.();
      });

      renderPage();

      const markBtn = await screen.findByTestId('mark-submitted-btn');
      expect(markBtn).not.toBeDisabled();
      fireEvent.click(markBtn);
      fireEvent.click(await screen.findByTestId('mark-confirm-btn'));

      await waitFor(() =>
        expect(mockMutate).toHaveBeenCalledWith(
          expect.objectContaining({
            organization: 'UKC',
            sport_type: 'nosework',
            status: 'submitted',
            xml_payload: null,
          }),
          expect.objectContaining({
            onError: expect.any(Function),
            onSuccess: expect.any(Function),
          })
        )
      );
      expect(mockInvoke).not.toHaveBeenCalled();
      expect(screen.getByTestId('mark-success')).toBeInTheDocument();
    });

    it('records ASCA manual submission history without generating XML or emailing', async () => {
      mockShowState.organization = 'ASCA';
      mockMutate.mockImplementationOnce((_input, options) => {
        options?.onSuccess?.();
      });

      renderPage();

      const markBtn = await screen.findByTestId('mark-submitted-btn');
      expect(markBtn).not.toBeDisabled();
      fireEvent.click(markBtn);
      fireEvent.click(await screen.findByTestId('mark-confirm-btn'));

      await waitFor(() =>
        expect(mockMutate).toHaveBeenCalledWith(
          expect.objectContaining({
            organization: 'ASCA',
            sport_type: 'scent_detection',
            status: 'submitted',
            xml_payload: null,
          }),
          expect.objectContaining({
            onError: expect.any(Function),
            onSuccess: expect.any(Function),
          })
        )
      );
      expect(mockInvoke).not.toHaveBeenCalled();
      expect(screen.getByTestId('mark-success')).toBeInTheDocument();
    });
  });

  // F6a (Lane 1.2 re-walk): the Organization trigger echoed the raw
  // `organization:sportType` value ("AKC:scent_work") instead of a human label.
  describe('Organization selector shows a human label, not the raw id (F6a)', () => {
    it('shows "AKC Scent Work" in the trigger, not "AKC:scent_work"', async () => {
      renderPage();
      const trigger = await screen.findByTestId('org-selector');
      expect(trigger.textContent ?? '').toMatch(/AKC Scent Work/);
      expect(trigger.textContent ?? '').not.toMatch(/AKC:scent_work/);
    });
  });

  // F4-XML (Lane 1.2 re-walk): the page led with the raw generated XML. It now
  // leads with a plain-English readiness checklist and keeps the XML behind a
  // "View electronic-submission details" disclosure.
  describe('Submission summary leads; raw XML is behind a disclosure (F4-XML)', () => {
    const akcDataWithRegNumbers = makeAKCSubmissionData();

    it('renders the human checklist and the disclosure (XML not the lead)', async () => {
      mockAKCData.data = akcDataWithRegNumbers;
      renderPage();

      await waitFor(() => expect(screen.getByTestId('submission-checklist')).toBeInTheDocument());
      const checklist = screen.getByTestId('submission-checklist');
      expect(checklist.textContent).toMatch(/1 entry is ready to send to AKC/);
      expect(checklist.textContent).toMatch(/All entries have AKC registration numbers/);

      // XML lives behind the disclosure rather than leading the page.
      expect(screen.getByTestId('xml-details')).toBeInTheDocument();
      expect(screen.getByText('View electronic-submission details')).toBeInTheDocument();
      expect(screen.queryByText('XML Preview')).not.toBeInTheDocument();
    });

    it('flags missing registration numbers in the checklist', async () => {
      mockAKCData.data = makeAKCSubmissionData({ entries: [{ registrationNumber: null }] });
      renderPage();

      const checklist = await screen.findByTestId('submission-checklist');
      expect(checklist.textContent).toMatch(/1 entry is missing AKC registration numbers/);
      expect(checklist.textContent).toMatch(/Send to AKC stays disabled/);
    });
  });
});
