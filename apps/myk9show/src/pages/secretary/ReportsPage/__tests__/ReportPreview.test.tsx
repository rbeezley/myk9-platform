import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ReportPreview } from '../ReportPreview';
import { printIframe } from '../reportPreviewUtils';
import { FOREIGN_REPORT_NOTICE_ID } from '../reportScopedRegistries';
import { getReportById } from '@/lib/reports/reportRegistry';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import type { ReportEntryFormData } from '@/lib/reports/types';
import type { Show } from '@/types/show-types';
import { fromAny } from '@total-typescript/shoehorn';

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  organization: 'AKC',
  clubName: 'Calm Canine Club',
  startDate: '2026-05-11',
  endDate: '2026-05-11',
} as Show;

const trials = fromAny<DbTrial[], unknown>([
  {
    id: 'trial-1',
    trial_number: 1,
    date: '2026-05-11',
    registry_id: 'AKC',
  },
]);

const ukcTrials = fromAny<DbTrial[], unknown>([{ ...trials[0], registry_id: 'UKC' }]);
const ascaTrials = fromAny<DbTrial[], unknown>([{ ...trials[0], registry_id: 'ASCA' }]);

const classes = [
  {
    id: 'class-1',
    trial_id: 'trial-1',
    element: 'Buried',
    level: 'Novice',
    section: '',
    judge_assignments: [
      { person_id: 'judge-one', people: { first_name: 'Judge', last_name: 'One' } },
    ],
  },
  {
    id: 'class-2',
    trial_id: 'trial-1',
    element: 'Interior',
    level: 'Advanced',
    section: '',
    judge_assignments: [
      { person_id: 'judge-two', people: { first_name: 'Judge', last_name: 'Two' } },
    ],
  },
] as unknown as DbClass[];

const entries = [
  {
    id: 'entry-1',
    class_id: 'class-1',
    armband: 101,
    run_order: 1,
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    search_time_seconds: 32.1,
    total_faults: 0,
    final_placement: 1,
    dog: {
      call_name: 'Scout',
      breed: 'Beagle',
      owner: { first_name: 'Jane', last_name: 'Handler' },
    },
  },
  {
    id: 'entry-2',
    class_id: 'class-2',
    armband: 202,
    run_order: 1,
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    search_time_seconds: 41.2,
    total_faults: 0,
    final_placement: 1,
    dog: {
      call_name: 'Riley',
      breed: 'Corgi',
      owner: { first_name: 'Alex', last_name: 'Handler' },
    },
  },
] as unknown as DbEntry[];

describe('ReportPreview', () => {
  it("prints the hosted officials in the trial chair's report preview (MYK9-1386)", async () => {
    render(
      <ReportPreview
        reportType="trial-chairman-report"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="trial-1"
        classId="all"
        dogId="all"
        sortOrder="run-order"
        isLoading={false}
        isError={false}
        dataState="ready"
        hosted={{
          hostedState: 'ready',
          refetch: () => {},
          officials: {
            chairperson: {
              name: 'Casey Chair',
              streetAddress: null,
              city: null,
              state: null,
              zipCode: null,
              phone: '555-0100',
              email: null,
            },
            secretary: null,
          },
        }}
      />
    );

    const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;
    await waitFor(() => {
      const text = iframe.contentDocument?.body.textContent ?? '';
      expect(text).toContain('Casey Chair');
      expect(text).toContain('555-0100');
    });
  });

  // check-in-sheet renders from the shared PDF renderer as of Task 6, so this
  // markup-path regression test moved to results-sheet — another
  // class-scoped report using the same `TrialInfoBox`/`resolveClassJudgeName`
  // path this test exercises. The PDF path's own judge-name coverage is
  // `toScoresheetModel.test.ts`'s "resolves the class judge from an
  // assignment over a stale denormalised name, and prints it".
  describe('built but empty previews (MYK9-2738)', () => {
    // A confirmed dog the dog filter does not pick: the page has entries, the form skips them all.
    function transferForm(
      entry: DbEntry,
      hostedState: 'ready' | 'refreshing' = 'ready',
      dogId = 'all'
    ) {
      return (
        <ReportPreview
          reportType="akc-scent-work-transfer-form"
          show={show}
          trials={trials}
          classes={classes}
          entries={[entry]}
          trialId="trial-1"
          classId="class-1"
          dogId={dogId}
          sortOrder="run-order"
          isLoading={false}
          hosted={{ hostedState, refetch: () => {} }}
          isError={false}
          dataState="ready"
        />
      );
    }

    function renderTransferForm(entry: DbEntry) {
      render(transferForm(entry));
      return screen.getByTitle('Report Preview') as HTMLIFrameElement;
    }

    // MYK9-3317: the empty check judges the chosen dog first, so a dog the form skips gets the
    // empty notice instead of a built page that prints nothing.
    it('shows the empty notice, not a frame, when the chosen dog is not on the form', () => {
      render(
        transferForm(
          { ...entries[0]!, dog_id: 'dog-a', entry_status: 'confirmed' } as DbEntry,
          'ready',
          'no-such-dog'
        )
      );
      expect(screen.queryByTitle('Report Preview')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(
        'This dog has no entry in this selection.'
      );
    });

    // The empty gate passes (a live `entries` row), but the hosted form data holds only withdrawn
    // dogs, so the form renders no markup: the frame is marked empty and Print says so.
    function entryForm(hostedState: 'ready' | 'refreshing' = 'ready') {
      const withdrawnDog = {
        dogId: 'dog-a',
        callName: 'Rosie',
        entries: [
          {
            id: 'entry-1',
            trialId: 'trial-1',
            classId: 'class-1',
            element: 'Buried',
            level: 'Novice',
            armband: null,
            handler: null,
            handlerId: null,
            submittedAt: null,
            entryStatus: 'withdrawn',
            checkInStatus: null,
          },
        ],
      };
      return (
        <ReportPreview
          reportType="akc-scent-work-entry-form"
          show={show}
          trials={trials}
          classes={classes}
          entries={[{ ...entries[0]!, entry_status: 'confirmed' } as DbEntry]}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          hosted={{
            hostedState,
            refetch: () => {},
            entryFormData: fromAny<ReportEntryFormData, unknown>({
              dogs: [withdrawnDog],
              secretary: null,
              trials: [],
              show: null,
              isLoading: false,
              isError: false,
            }),
          }}
          isError={false}
          dataState="ready"
        />
      );
    }

    it('marks the frame empty when the rendered form has no markup, so Print says so', async () => {
      render(entryForm());
      const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;
      const print = vi.fn();
      await waitFor(() => expect(iframe).toHaveAttribute('data-report-empty', 'true'));
      iframe.contentWindow!.print = print;

      expect(printIframe({ current: iframe })).toBe('empty');
      expect(print).not.toHaveBeenCalled();
    });

    it('drops the empty mark when the hosted data is refreshing, so Print says building', async () => {
      const { rerender } = render(entryForm());
      const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;
      await waitFor(() => expect(iframe).toHaveAttribute('data-report-empty', 'true'));

      rerender(entryForm('refreshing'));

      await waitFor(() => expect(iframe).not.toHaveAttribute('data-report-empty'));
      expect(printIframe({ current: iframe })).toBe('not-ready');
    });

    it('leaves the frame unmarked and prints when a form has a page', async () => {
      const iframe = renderTransferForm({
        ...entries[0]!,
        entry_status: 'confirmed',
      } as DbEntry);
      const print = vi.fn();
      await waitFor(() =>
        expect(iframe.contentDocument?.body.textContent).toContain('Class Transfer Form')
      );
      iframe.contentWindow!.print = print;

      expect(iframe).not.toHaveAttribute('data-report-empty');
      expect(printIframe({ current: iframe })).toBe('printed');
      expect(print).toHaveBeenCalledOnce();
    });
  });

  it('says the neutral reason when a check-in sheet selection holds only moved dogs', () => {
    render(
      <ReportPreview
        reportType="check-in-sheet"
        show={show}
        trials={trials}
        classes={classes}
        entries={[{ ...entries[0]!, entry_status: 'moved' } as DbEntry]}
        trialId="trial-1"
        classId="class-1"
        dogId="all"
        sortOrder="run-order"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'None of the dogs in this selection go on this report, so there is nothing to print.'
    );
  });

  it('renders assignment-backed class judges in results sheet previews', async () => {
    const assignmentClasses = [
      {
        ...classes[0],
        judge_assignments: [
          {
            person_id: 'judge-1',
            people: { first_name: 'Assigned', last_name: 'Judge' },
          },
        ],
      },
    ] as unknown as DbClass[];

    render(
      <ReportPreview
        reportType="results-sheet"
        show={show}
        trials={trials}
        classes={assignmentClasses}
        entries={[entries[0]!]}
        trialId="trial-1"
        classId="class-1"
        dogId="all"
        sortOrder="run-order"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );

    const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;

    await waitFor(() => {
      const text = iframe.contentDocument?.body.textContent ?? '';
      expect(text).toContain('Assigned Judge');
      expect(text).not.toContain('Judge One');
      expect(text).not.toContain('Judge: TBD');
    });
  });

  it('honors class scope for result catalog deep links', async () => {
    render(
      <ReportPreview
        reportType="result-catalog"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="trial-1"
        classId="class-1"
        dogId="all"
        sortOrder="placement"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );

    const scrollArea = screen.getByRole('region', { name: 'Report preview scroll area' });
    expect(scrollArea.className).toContain('overflow-x-auto');
    expect(scrollArea).toHaveAttribute('tabindex', '0');
    const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;

    await waitFor(() => {
      const text = iframe.contentDocument?.body.textContent ?? '';
      expect(text).toContain('Element:Buried');
      expect(text).toContain('Level:Novice');
      expect(text).toContain('Scout');
      expect(text).toContain('Initials');
      expect(text).not.toContain("Judge's Signature");
      expect(text).not.toContain('Element:Interior');
      expect(text).not.toContain('Level:Advanced');
      expect(text).not.toContain('Riley');
    });
  });

  it('ignores classId for show reports that do not declare class scope', async () => {
    render(
      <ReportPreview
        reportType="show-catalog"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="trial-1"
        classId="class-1"
        dogId="all"
        sortOrder="armband"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );

    const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;

    await waitFor(() => {
      const text = iframe.contentDocument?.body.textContent ?? '';
      expect(text).toContain('Scout');
      expect(text).toContain('Riley');
      expect(text).toContain('May 11, 2026');
      expect(text).not.toContain('2026-05-11');
    });
  });

  it('announces the loading state via role=status', () => {
    render(
      <ReportPreview
        reportType="result-catalog"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="armband"
        isLoading={true}
        isError={false}
        dataState="loading"
      />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading report data');
    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('renders a retry affordance on error and calls onRetry when clicked', async () => {
    const onRetry = vi.fn();
    render(
      <ReportPreview
        reportType="result-catalog"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="armband"
        isLoading={false}
        isError={true}
        dataState="error"
        onRetry={onRetry}
      />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'assertive');

    const retry = screen.getByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  describe('PDF-backed reports (check-in sheet, scoresheet)', () => {
    const originalCheckInBuildPdf = getReportById('check-in-sheet')!.buildPdf;

    afterEach(() => {
      getReportById('check-in-sheet')!.buildPdf = originalCheckInBuildPdf;
    });

    it('renders the check-in sheet PDF into the iframe via an object URL', async () => {
      render(
        <ReportPreview
          reportType="check-in-sheet"
          show={show}
          trials={trials}
          classes={classes}
          entries={[entries[0]!]}
          trialId="trial-1"
          classId="class-1"
          dogId="all"
          sortOrder="run-order"
          isLoading={false}
          isError={false}
          dataState="ready"
        />
      );

      const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;
      await waitFor(() => {
        expect(iframe.src).toMatch(/^blob:/);
      });
    });

    it('shows an inline error with a retry when the PDF renderer throws', async () => {
      const buildPdf = vi.fn(() => {
        throw new Error('Before-trial packet is too large to upload.');
      });
      getReportById('check-in-sheet')!.buildPdf = buildPdf;

      render(
        <ReportPreview
          reportType="check-in-sheet"
          show={show}
          trials={trials}
          classes={classes}
          entries={[entries[0]!]}
          trialId="trial-1"
          classId="class-1"
          dogId="all"
          sortOrder="run-order"
          isLoading={false}
          isError={false}
          dataState="ready"
        />
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Before-trial packet is too large to upload.');
      expect(buildPdf).toHaveBeenCalledTimes(1);

      const retry = screen.getByRole('button', { name: 'Try again' });
      await userEvent.click(retry);
      expect(buildPdf).toHaveBeenCalledTimes(2);
    });

    it('says the sheet is building while the renderer loads, then shows it (MYK9-2582)', async () => {
      let finish: (bytes: Uint8Array) => void = () => undefined;
      getReportById('check-in-sheet')!.buildPdf = vi.fn(
        () => new Promise<Uint8Array>(resolve => (finish = resolve))
      );

      render(
        <ReportPreview
          reportType="check-in-sheet"
          show={show}
          trials={trials}
          classes={classes}
          entries={[entries[0]!]}
          trialId="trial-1"
          classId="class-1"
          dogId="all"
          sortOrder="run-order"
          isLoading={false}
          isError={false}
          dataState="ready"
        />
      );

      expect(await screen.findByText('Building the sheet…')).toBeInTheDocument();
      finish(new Uint8Array([1]));
      const iframe = screen.getByTitle('Report Preview') as HTMLIFrameElement;
      await waitFor(() => expect(iframe.src).toMatch(/^blob:/));
      expect(screen.queryByText('Building the sheet…')).not.toBeInTheDocument();
    });
  });

  it('omits the retry button when no onRetry handler is provided', () => {
    render(
      <ReportPreview
        reportType="result-catalog"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="armband"
        isLoading={false}
        isError={true}
        dataState="error"
      />
    );

    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  describe('states that used to be indistinguishable', () => {
    it('says the entries could not be CHECKED, not that there are none', () => {
      render(
        <ReportPreview
          reportType="check-in-sheet"
          show={show}
          trials={trials}
          classes={classes}
          entries={undefined}
          trialId="all"
          classId="all"
          dogId="all"
          sortOrder="run-order"
          isLoading={false}
          isError={false}
          dataState="unavailable"
        />
      );

      expect(screen.getByText(/could not be checked/i)).toBeInTheDocument();
      // The whole point: the old copy asserted something about the CLASS.
      expect(screen.queryByText(/No entries found/i)).toBeNull();
    });

    it('tells the secretary a download-only form downloads, when one is offered', () => {
      render(
        <ReportPreview
          reportType="asca-scent-detection-trial-roster"
          show={show}
          trials={ascaTrials}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction
        />
      );

      expect(screen.getByText(/is a downloadable form/i)).toBeInTheDocument();
      expect(screen.queryByText(/different registry/i)).toBeNull();
    });

    it('does not claim a registry mismatch merely because the download is not pressable yet', () => {
      // The regression this guards: hasDownloadAction was derived from
      // `!disabled`, so the default state (no trial picked) printed "this form
      // belongs to a different registry" -- contradicting the "Pick a trial
      // above" line in the controls bar directly above it.
      render(
        <ReportPreview
          reportType="asca-scent-detection-trial-roster"
          show={show}
          trials={ascaTrials}
          classes={classes}
          entries={entries}
          trialId="all"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction
          downloadBlockedReason="Pick a trial above to enable this."
        />
      );

      expect(screen.queryByText(/different registry/i)).toBeNull();
      expect(screen.getByText(/Pick a trial above to enable this/i)).toBeInTheDocument();
    });

    it('says a static registry form has no fillable fields, not that it arrives filled in (MYK9-828)', () => {
      render(
        <ReportPreview
          reportType="asca-scent-detection-score-sheet"
          show={show}
          trials={ukcTrials.map(trial => ({ ...trial, registry_id: 'ASCA' }))}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction
        />
      );

      expect(screen.getByText(/no fillable fields/i)).toBeInTheDocument();
      expect(screen.queryByText(/already filled in/i)).toBeNull();
    });

    it('still promises a filled-in form for a report that actually fills one', () => {
      render(
        <ReportPreview
          reportType="ukc-nosework-trial-report"
          show={show}
          trials={ukcTrials}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction
        />
      );

      expect(screen.getByText(/already filled in/i)).toBeInTheDocument();
      expect(screen.queryByText(/no fillable fields/i)).toBeNull();
    });

    it('does say so when the form really is for another registry', () => {
      render(
        <ReportPreview
          reportType="asca-scent-detection-trial-roster"
          show={show}
          trials={trials}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction={false}
        />
      );

      const notice = screen.getByRole('status');
      expect(notice).toHaveTextContent(/is for another registry/i);
      expect(notice).toHaveAttribute('id', FOREIGN_REPORT_NOTICE_ID);
      expect(screen.queryByText(/is a downloadable form/i)).toBeNull();
    });

    it('still explains a download-only form with no action when the trial registry is unknown', () => {
      const unknownTrials = fromAny<DbTrial[], unknown>([{ ...trials[0], registry_id: null }]);
      render(
        <ReportPreview
          reportType="asca-scent-detection-trial-roster"
          show={show}
          trials={unknownTrials}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction={false}
        />
      );

      expect(screen.getByText(/is a downloadable form/i)).toBeInTheDocument();
      expect(
        screen.getByText(/different registry than the trial you have selected/i)
      ).toBeInTheDocument();
    });

    it('says so instead of rendering an HTML report from another registry', () => {
      const { container } = render(
        <ReportPreview
          reportType="trial-secretary-report"
          show={show}
          trials={ukcTrials}
          classes={classes}
          entries={entries}
          trialId="trial-1"
          classId="all"
          dogId="all"
          sortOrder="armband"
          isLoading={false}
          isError={false}
          dataState="ready"
          hasDownloadAction={false}
        />
      );

      expect(screen.getByRole('status')).toHaveTextContent(/different registry/i);
      expect(container.querySelector('iframe')).toBeNull();
    });

    it('reports a missing show as settled, not as loading forever', () => {
      // With no show there is no showId, so the trials query is enabled:false
      // and isPending forever -- which reads as 'loading'. Checked first.
      render(
        <ReportPreview
          reportType="check-in-sheet"
          show={null}
          trials={undefined}
          classes={undefined}
          entries={undefined}
          trialId="all"
          classId="all"
          dogId="all"
          sortOrder="run-order"
          isLoading={true}
          isError={false}
          dataState="loading"
        />
      );

      expect(screen.getByText(/This show could not be loaded/i)).toBeInTheDocument();
      expect(screen.queryByText(/Loading report data/i)).toBeNull();
    });
  });
});
