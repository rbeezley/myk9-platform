import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useReportData } from '@/hooks/queries/useReportData';
import { getReportById } from '@/lib/reports/reportRegistry';
import { ReportControlsBar } from './ReportControlsBar';
import { ReportPhaseSections } from './ReportPhaseSections';
import { useReportPrintStatus } from './useReportPrintStatus';
import { useFocusReportControls } from './useFocusReportControls';
import { resolveShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { ReportPreviewBody } from './ReportPreviewBody';
import { printIframe } from './reportPreviewUtils';
import { useOfficialReportDownload } from './useOfficialReportDownload';
import { ShowDeskReturnLink } from '@/features/show-map/cockpit/ShowDeskReturnLink';
import type { ReportScope } from '@/lib/reports/types';
import { resolveReportScope } from '@/lib/reports/reportScope';
import { buildReportPaperworkDescriptor } from '@/features/show-map/cockpit/buildReportPaperworkDescriptor';
import { isEmptyDescriptor } from '@/features/show-map/cockpit/printedSheetDescriptor';
import type { PaperworkDescriptor } from '@/features/show-map/cockpit/paperworkPrintState';
import { recordPaperworkPrinted } from '@/features/show-map/cockpit/paperworkPrintActions';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useReportDogOptions } from './useReportDogOptions';
import { useReportScopeOptions } from './useReportScopeOptions';
import { useJudgeDayReportScope } from './useJudgeDayReportScope';
import type { ReportDbEntry } from '@/lib/reports/types';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { useHostedReportData } from './useHostedReportData';
import { blockedPrintMessage, resolvePrintReadiness } from './reportReadinessCopy';
import { ReportPrintStatus } from './ReportPrintStatus';
import { TrialFinancialsCard } from './TrialFinancialsCard';
import { isReportForeignToScope } from './reportScopedRegistries';
import { getReportRenderingMode } from './reportRenderingMode';
import { officialFormJudgeBlock } from './reportJudgeGate';

const DEFAULT_REPORT_ID = 'check-in-sheet';

export interface InitialReportScope {
  trialId: string;
  classId: string;
  dogId: string;
}

function nonEmptyParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value ? value : undefined;
}

// Exported for unit testing — keeps the deep-link logic verifiable without
// asserting against shadcn SelectValue render internals.
// eslint-disable-next-line react-refresh/only-export-components
export function resolveInitialReportId(queryParam: string | null): string {
  if (!queryParam) return DEFAULT_REPORT_ID;
  const candidate = getReportById(queryParam);
  return candidate?.enabled ? queryParam : DEFAULT_REPORT_ID;
}

const EDIT_PANEL_PARAMS = ['edit', 'editTab', 'editFocus'];

function withoutEditPanelParams(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of EDIT_PANEL_PARAMS) params.delete(key);
  return params.toString();
}

// eslint-disable-next-line react-refresh/only-export-components
export function resolveInitialReportScope(params: URLSearchParams): InitialReportScope {
  return {
    trialId: nonEmptyParam(params, 'trialId') ?? 'all',
    classId: nonEmptyParam(params, 'classId') ?? 'all',
    dogId: nonEmptyParam(params, 'dogId') ?? 'all',
  };
}

export default function ReportsPage() {
  const params = useParams<{ showId?: string; id?: string }>();
  const showId = params.showId ?? params.id;
  const { show: currentShow } = useFastShowDetails(showId);
  // Sections are ordered nearest-in-time first by the show's own phase; nothing is gated.
  const linkShowId = showId ?? currentShow?.id;
  const [searchParams] = useSearchParams();
  const { key: locationKey } = useLocation();
  const [initialScope] = useState(() => resolveInitialReportScope(searchParams));
  // Resolve once on mount so subsequent ?report= changes don't fight the
  // user's manual dropdown selection.
  const [reportType, setReportType] = useState(() =>
    resolveInitialReportId(searchParams.get('report'))
  );
  const [trialId, setTrialId] = useState<string>(initialScope.trialId);
  const [classId, setClassId] = useState<string>(initialScope.classId);
  const [dogId, setDogId] = useState<string>(initialScope.dogId);
  // The Trial financials card has its own pick (`financialsTrial`): it must not move the scope of
  // the report below it, and `trialId` keeps meaning the report's trial.
  const [financialsTrialId, setFinancialsTrialId] = useState<string>(
    () => nonEmptyParam(searchParams, 'financialsTrial') ?? 'all'
  );
  const { user } = useAuthContext();
  const [armbandDescriptor, setArmbandDescriptor] = useState<PaperworkDescriptor | null>(null);
  const effectiveScope = useMemo<ReportScope>(
    () => resolveReportScope({ showId: showId ?? '', trialId, classId }),
    [showId, trialId, classId]
  );
  const report = getReportById(reportType);
  const [sortOrder, setSortOrder] = useState(report?.defaultSort ?? 'run-order');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const { controlsRef, focusControls } = useFocusReportControls({
    focusOnMount: Boolean(getReportById(searchParams.get('report') ?? '')?.enabled),
  });

  // A launcher row (Run order, Financial report...) navigates here while this page is already
  // mounted: follow it. Keyed on the navigation itself, not on the address, so choosing the row
  // already showing (or one whose link names a different scope) still counts, and picking a card
  // on this page (no navigation) never does.
  const [seenLocationKey, setSeenLocationKey] = useState(locationKey);
  const [seenSearch, setSeenSearch] = useState(searchParams.toString());
  const [followedNavigation, setFollowedNavigation] = useState(0);
  if (seenLocationKey !== locationKey) {
    setSeenLocationKey(locationKey);
    const search = searchParams.toString();
    setSeenSearch(search);
    // Opening or closing the Edit show panel moves the address too (and the shell strips its own
    // params straight after): that is not a request for a report.
    const onlyEditPanelMoved =
      search !== seenSearch &&
      withoutEditPanelParams(search) === withoutEditPanelParams(seenSearch);
    const requested = onlyEditPanelMoved
      ? undefined
      : getReportById(searchParams.get('report') ?? '');
    if (requested?.enabled) {
      setReportType(requested.id);
      setSortOrder(requested.defaultSort ?? 'run-order');
      // The link names its own scope (or none): never keep the old report's trial, class or dog,
      // which the new report may not even show a control for.
      const scope = resolveInitialReportScope(searchParams);
      setTrialId(scope.trialId);
      setClassId(scope.classId);
      setDogId(scope.dogId);
      setFollowedNavigation(count => count + 1);
    }
  }
  useEffect(() => {
    if (followedNavigation > 0) focusControls();
  }, [followedNavigation, focusControls]);

  const {
    show,
    trials,
    classes,
    entries,
    catalogProfilesReadComplete,
    dataState,
    isReady,
    isLoading,
    isError,
    refetch,
  } = useReportData({
    show: currentShow,
    trialId,
    classId,
  });
  // MYK9-280: the page owns the hosted fetch; MYK9-721: Print and the preview
  // gate on the same readiness for it as for the report rows.
  const reportClassIds = useMemo(
    () => (classes as Array<{ id: string }> | undefined)?.map(c => c.id),
    [classes]
  );
  const hospitalityTrials = useMemo(
    () =>
      ((trials ?? currentShow?.trials ?? []) as Array<{ id: string; date?: string | null }>).map(
        t => ({ id: t.id, date: t.date })
      ),
    [currentShow?.trials, trials]
  );
  const hosted = useHostedReportData({
    reportType,
    showId: show?.id,
    trialId: trialId !== 'all' ? trialId : undefined,
    dogId: dogId !== 'all' ? dogId : undefined,
    classIds: reportClassIds,
    trials: hospitalityTrials,
    sourceEntries: entries,
  });
  const printReadiness = resolvePrintReadiness(dataState, hosted.hostedState);
  // During a paused/loading or cold-replica report-trials query, retain the
  // show detail's already-loaded trials for timezone and registry scope. The
  // show detail and report query share the same show, so a non-empty detail row
  // is the only useful answer when the scoped query has no rows yet.
  const resolvedTrials = useMemo(
    () => trials ?? currentShow?.trials ?? [],
    [currentShow?.trials, trials]
  );
  const showTimeZone = getEntryWindowTimezone(
    resolvedTrials as Array<{
      id?: string | null;
      date?: string | null;
      timezone?: string | null;
    }>
  );
  const showTimePhase = resolveShowTimePhase(currentShow, new Date(), showTimeZone);

  const { trialOptions, classOptions } = useReportScopeOptions(resolvedTrials, classes);

  // MYK9-1036: one judge's day of the Result Catalog, a filter over this show-wide read.
  const judgeDay = useJudgeDayReportScope({
    reportType,
    searchParams,
    dataState,
    classes: classes as Array<{ id: string; trial_id?: string | null }> | undefined,
    entries: entries as ReportDbEntry[] | undefined,
    trials: resolvedTrials as Array<{ id: string; date?: string | null }>,
  });
  const { dogs: dogOptions, unavailable: dogOptionsUnavailable } = useReportDogOptions(
    showId,
    report?.supportsDogFilter ?? false
  );
  const handleReportTypeChange = (value: string) => {
    setReportType(value);
    const newReport = getReportById(value);
    setSortOrder(newReport?.defaultSort ?? 'run-order');
    if (!newReport?.scopes.includes(effectiveScope.kind)) {
      if (effectiveScope.kind === 'class' && newReport?.scopes.includes('trial')) {
        setClassId('all');
      } else {
        setTrialId('all');
        setClassId('all');
      }
    }
    setDogId('all');
  };

  const handleTrialChange = (value: string) => {
    judgeDay.clear();
    setTrialId(value);
    setDogId('all');
    setClassId('all');
  };

  const handleClassChange = (value: string) => {
    judgeDay.clear();
    setClassId(value);
  };

  // A judge's day spans trials, so it reads the whole show: it replaces the trial and class picks.
  const handleJudgeDayChange = (key: string) => {
    judgeDay.control?.onChange(key);
    setTrialId('all');
    setClassId('all');
  };

  const setCurrentArmbandDescriptor = useCallback(
    (descriptor: PaperworkDescriptor | null) => setArmbandDescriptor(descriptor),
    []
  );

  const paperworkDescriptor = useMemo(() => {
    if (reportType === 'armband-labels') return armbandDescriptor;
    const descriptor = buildReportPaperworkDescriptor({
      reportId: reportType,
      scope: effectiveScope,
      classes: (classes ?? []) as unknown as Parameters<
        typeof buildReportPaperworkDescriptor
      >[0]['classes'],
      entries: (entries ?? []) as unknown as Parameters<
        typeof buildReportPaperworkDescriptor
      >[0]['entries'],
      assignedJudges: show?.assignedJudges,
      printedSheets: {
        trials: (trials ?? []) as unknown as DbTrial[],
        classes: (classes ?? []) as unknown as DbClass[],
        entries: (entries ?? []) as unknown as ReportDbEntry[],
      },
    });
    // A sheet that prints nothing is never recorded, and has no status of its own.
    return descriptor && isEmptyDescriptor(descriptor) ? null : descriptor;
  }, [
    armbandDescriptor,
    reportType,
    effectiveScope,
    classes,
    entries,
    trials,
    show?.assignedJudges,
  ]);
  const { printStatusUnavailable, printStatusChecking, printStatusKnown, printState, printChips } =
    useReportPrintStatus({
      showId: showId ?? '',
      reportType,
      dataState,
      paperworkDescriptor,
      armbandDescriptor,
      scope: effectiveScope,
      classes,
      entries,
      trials,
      assignedJudges: show?.assignedJudges,
      timeZone: showTimeZone,
    });

  const previewClasses = judgeDay.scoped?.classes ?? classes;
  const previewEntries = judgeDay.scoped?.entries ?? entries;

  // MYK9-1854: an official AKC form never prints, or downloads, while a class has no judge.
  const judgeBlock = officialFormJudgeBlock(
    reportType,
    show,
    resolvedTrials as Parameters<typeof officialFormJudgeBlock>[2],
    previewClasses as Parameters<typeof officialFormJudgeBlock>[3],
    trialId,
    classId
  );

  const handlePrint = () => {
    if (judgeBlock) {
      toast(judgeBlock);
      return;
    }
    // Check the DATA before the iframe. A paused query renders an empty report
    // whose iframe body is non-empty, so printIframe() happily returns true and
    // the secretary gets a roster with no dogs on it.
    //
    // Armband labels are exempt (see blockedPrintMessage).
    const blockedMessage = blockedPrintMessage(reportType, printReadiness);
    if (blockedMessage) {
      toast(blockedMessage);
      return;
    }
    // A linked judge day that is not in this show would print an empty catalog (MYK9-1036).
    if (judgeDay.notFoundMessage) {
      toast(judgeDay.notFoundMessage);
      return;
    }
    const printResult = printIframe(iframeRef);
    if (printResult === 'empty') {
      toast('There are no eligible entries to print for this selection.');
      return;
    }
    if (printResult === 'not-ready') {
      toast('Still building the preview. It will be ready in a moment.');
      return;
    }
    // Offered, not demanded. window.print() reports nothing back -- not whether
    // a printer was chosen, not whether the secretary pressed Escape -- so a
    // modal raised here asks "Did the Check-in Sheet print correctly?" about
    // paper that may not exist, which is the confirmation-dialog-for-a-routine-
    // action that docs/INTENT.md names as a secretary anti-pattern. A toast
    // makes the same record available and costs nothing to ignore.
    //
    // The packet panel's "Mark printed" button still opens the dialog, and
    // should: there the secretary asked for it.
    if (paperworkDescriptor) {
      const descriptor = paperworkDescriptor;
      if (!printStatusKnown || !printState) {
        toast(
          printStatusUnavailable
            ? 'Print dialog opened. Restart the app before recording it printed because print status is unavailable.'
            : 'Print dialog opened. Wait for print status to finish loading before recording it printed.'
        );
        return;
      }
      // "Print dialog opened", not "Sent to your printer" -- the comment above
      // says window.print() reports nothing back, so claiming it printed would
      // assert the very thing that is unknowable.
      toast('Print dialog opened.', {
        action: {
          label: 'Mark printed',
          onClick: () => void confirmPrinted(descriptor),
        },
      });
    }
  };

  const confirmPrinted = async (descriptor: PaperworkDescriptor) => {
    if (!user || !printStatusKnown || !printState) {
      toast.error('Print status is unavailable. Restart the app before recording it printed.');
      return;
    }
    try {
      await recordPaperworkPrinted({
        descriptor,
        user,
        message: 'Marked as printed.',
        undoReason: 'Undid print confirmation',
        undoFailureMessage: 'Could not undo that. The packet is still marked printed.',
      });
    } catch {
      toast.error('Could not save that. Nothing was recorded, so try marking it printed again.');
    }
  };

  const downloadAction = useOfficialReportDownload({
    reportType,
    showId,
    currentShowName: currentShow?.name,
    show,
    trials,
    classes,
    entries,
    trialId,
    classId,
    dogId,
    sortOrder,
    isReady,
  });

  // A deep link keeps a foreign-registry report reachable; it gets no Print and no Download.
  const isForeignReport = isReportForeignToScope(reportType, trialOptions, trialId);
  // A per-trial report on a show with no trials shows a notice, not a page, so Print has nothing to print.
  const hasNoTrialsToPrint =
    dataState === 'ready' &&
    report != null &&
    getReportRenderingMode(report) === 'trial' &&
    (trials ?? []).length === 0;
  const officialPdfAction = isForeignReport
    ? undefined
    : downloadAction && judgeBlock
      ? { ...downloadAction, disabled: true, disabledReason: judgeBlock }
      : downloadAction;

  return (
    // px-4: this project's `.container` compiles to width + max-widths only,
    // with no horizontal padding, and nothing up the tree supplies any -- so at
    // 375px the heading and the packet card sat flush against both edges.
    <div className="container mx-auto flex flex-col px-4 py-6">
      <ShowDeskReturnLink showId={showId} className="mb-2 self-start" />
      {/* Page header */}
      <div className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pick a report, narrow it to a trial or class, then print or download.
        </p>
      </div>

      <ReportPhaseSections
        reportType={reportType}
        trialId={trialId}
        trials={trialOptions}
        showId={linkShowId}
        showPhase={showTimePhase}
        printChips={printChips}
        onReportTypeChange={value => {
          handleReportTypeChange(value);
          focusControls();
        }}
      />

      <TrialFinancialsCard
        trialId={financialsTrialId}
        trials={trialOptions}
        onPickTrial={setFinancialsTrialId}
      />

      <ReportPrintStatus
        hasDescriptor={Boolean(paperworkDescriptor)}
        isChecking={printStatusChecking}
        isUnavailable={printStatusUnavailable}
        state={printState}
      />

      {/* Controls */}
      <div
        ref={controlsRef}
        tabIndex={-1}
        role="group"
        aria-label="Report controls"
        className="scroll-mt-4 focus:outline-none"
      >
        <ReportControlsBar
          reportType={reportType}
          trialId={trialId}
          classId={classId}
          dogId={dogId}
          sortOrder={sortOrder}
          trials={trialOptions}
          classes={classOptions}
          dogs={dogOptions}
          dogsUnavailable={dogOptionsUnavailable}
          onTrialChange={handleTrialChange}
          onClassChange={handleClassChange}
          onDogChange={setDogId}
          onSortChange={setSortOrder}
          onPrint={handlePrint}
          printDisabled={isForeignReport || hasNoTrialsToPrint}
          officialPdfAction={officialPdfAction}
          judgeDay={judgeDay.control && { ...judgeDay.control, onChange: handleJudgeDayChange }}
        />
      </div>

      {/* Preview — the report iframe is a fixed 8.5in (letter) page. On viewports
          narrower than that (tablet/phone) it must scroll horizontally inside this
          container rather than overflow the page and clip the report's left edge.
          `w-fit mx-auto` centers it when there's room and keeps the left edge
          reachable when it overflows (unlike `flex justify-center`). */}
      <div className="mt-6 overflow-x-auto">
        <ReportPreviewBody
          reportType={reportType}
          showId={showId}
          scope={effectiveScope}
          show={show}
          trials={trials}
          classes={previewClasses}
          entries={previewEntries}
          trialId={trialId}
          classId={classId}
          dogId={dogId}
          sortOrder={sortOrder}
          isLoading={isLoading}
          isError={isError}
          dataState={dataState}
          hosted={hosted}
          catalogProfilesReadComplete={catalogProfilesReadComplete}
          hasDownloadAction={Boolean(officialPdfAction)}
          downloadBlockedReason={
            officialPdfAction?.disabled ? officialPdfAction.disabledReason : undefined
          }
          onRetry={() => {
            refetch();
            hosted.refetch();
          }}
          iframeRef={iframeRef}
          onArmbandDescriptorChange={setCurrentArmbandDescriptor}
        />
      </div>
    </div>
  );
}
