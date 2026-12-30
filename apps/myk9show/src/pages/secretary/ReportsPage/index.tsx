import { useState, useRef, useMemo, useCallback } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useReportData } from '@/hooks/queries/useReportData';
import { getReportById, reportNeedsSavedCopy } from '@/lib/reports/reportRegistry';
import { BEFORE_TRIAL_PACKET_REPORT_ID } from '@/lib/reports/beforeTrialPacketReport';
import { resolveInitialReportId, resolveInitialReportScope } from './initialReport';
import { BeforeTrialPacketCard } from './BeforeTrialPacketCard';
import { useFollowReportNavigation } from './useFollowReportNavigation';
import { ReportControlsBar } from './ReportControlsBar';
import { ReportPicker } from './ReportPicker';
import { SelectedReportHeader } from './SelectedReportHeader';
import { requestedReportParam, useFinancialView } from './useFinancialView';
import { useReportFavorites } from './useReportFavorites';
import { useReportPane } from './useReportPane';
import { useReportTrialPick } from './useReportTrialPick';
import { reportScopeHandlers } from './reportScopeHandlers';
import { useReportPrintAction } from './useReportPrintAction';
import { describePrintScope } from './printScope';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import {
  printDisabledNoticeId,
  reportHasNoTrials,
  reportHasNothingToPrint,
} from './reportEmptyState';
import { useReportPrintStatus } from './useReportPrintStatus';
import { useReportPaperworkDescriptor } from './useReportPaperworkDescriptor';
import { useFocusReportControls } from './useFocusReportControls';
import { resolveShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { ReportPreviewBody } from './ReportPreviewBody';
import { useOfficialReportDownload } from './useOfficialReportDownload';
import { isShowWideOfficialPdfReport } from '@/features/organization-forms/officialPdfReports';
import { ShowDeskReturnLink } from '@/features/show-map/cockpit/ShowDeskReturnLink';
import type { ReportScope } from '@/lib/reports/types';
import { resolveReportScope } from '@/lib/reports/reportScope';
import type { PaperworkDescriptor } from '@/features/show-map/cockpit/paperworkPrintState';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useReportDogOptions } from './useReportDogOptions';
import { useReportScopeOptions } from './useReportScopeOptions';
import { useJudgeDayReportScope } from './useJudgeDayReportScope';
import type { ReportDbEntry } from '@/lib/reports/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import { useHostedReportData } from './useHostedReportData';
import { resolvePrintReadiness } from './reportReadinessCopy';
import { ReportPrintStatus } from './ReportPrintStatus';
import { TrialFinancialsCard } from './TrialFinancialsCard';
import { isReportForeignToScope, offeredLayoutOptions } from './reportScopedRegistries';
import { officialFormJudgeBlock } from './reportJudgeGate';

// Exported for unit testing; they live in initialReport.ts.
// eslint-disable-next-line react-refresh/only-export-components
export { resolveInitialReportId, resolveInitialReportScope };
export type { InitialReportScope } from './initialReport';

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
    resolveInitialReportId(requestedReportParam(searchParams))
  );
  const [classId, setClassId] = useState<string>(initialScope.classId);
  const [dogId, setDogId] = useState<string>(initialScope.dogId);
  const report = getReportById(reportType);
  const trialPick = useReportTrialPick(initialScope.trialId, report);
  const { trialId } = trialPick;
  const effectiveScope = useMemo<ReportScope>(
    () => resolveReportScope({ showId: showId ?? '', trialId, classId }),
    [showId, trialId, classId]
  );
  const { financialView, setFinancialView, financialsTrialId, setFinancialsTrialId, ...financial } =
    useFinancialView(searchParams);
  const isTrialFeesView = reportType === 'financial-report' && financialView === 'trial';
  const isPacketView = reportType === BEFORE_TRIAL_PACKET_REPORT_ID;
  const { user } = useAuthContext();
  const favorites = useReportFavorites(user?.id);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const reportPaneRef = useRef<HTMLElement>(null);
  const reportListRef = useRef<HTMLDivElement>(null);
  const pane = useReportPane(Boolean(requestedReportParam(searchParams)), reportPaneRef, {
    ref: reportListRef,
    reportId: reportType,
  });
  const [armbandDescriptor, setArmbandDescriptor] = useState<PaperworkDescriptor | null>(null);
  const [sortOrder, setSortOrder] = useState(report?.defaultSort ?? 'run-order');
  const [layout, setLayout] = useState('full');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const { controlsRef, focusControls } = useFocusReportControls({
    fallbackRef: reportPaneRef,
    focusOnMount: Boolean(getReportById(requestedReportParam(searchParams) ?? '')?.enabled),
  });

  useFollowReportNavigation({
    locationKey,
    searchParams,
    focusControls,
    onRequested: (requested, linkParams) => {
      const scope = resolveInitialReportScope(linkParams);
      setReportType(requested.id);
      setSortOrder(requested.defaultSort ?? 'run-order');
      trialPick.pick(scope.trialId, requested);
      setClassId(scope.classId);
      setDogId(scope.dogId);
      financial.followLink(linkParams);
      pane.openReport();
    },
  });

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
    // MYK9-3683: an event-wide form reads every trial and class, however the page was linked.
    trialId: isShowWideOfficialPdfReport(reportType) ? 'all' : trialId,
    classId: isShowWideOfficialPdfReport(reportType) ? 'all' : classId,
    catalogNumbers: reportType === 'result-catalog',
    needsSavedCopy: reportNeedsSavedCopy(reportType),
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
  const trialChoice = trialPick.offer(report, trialOptions);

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
  const { handleReportTypeChange, handleTrialChange, handleClassChange } = reportScopeHandlers({
    trialPick,
    scopeKind: effectiveScope.kind,
    report,
    trials: trialOptions,
    clearJudgeDay: judgeDay.clear,
    setReportType,
    setSortOrder,
    setClassId,
    setDogId,
  });

  // A judge's day spans trials, so it reads the whole show: it replaces the trial and class picks.
  const handleJudgeDayChange = (key: string) => {
    judgeDay.control?.onChange(key);
    trialPick.pick('all', report);
    setClassId('all');
  };

  const setCurrentArmbandDescriptor = useCallback(
    (descriptor: PaperworkDescriptor | null) => setArmbandDescriptor(descriptor),
    []
  );

  const paperworkDescriptor = useReportPaperworkDescriptor({
    reportType,
    scope: effectiveScope,
    armbandDescriptor,
    trials,
    classes,
    entries,
    assignedJudges: show?.assignedJudges,
  });
  const { printStatusUnavailable, printStatusKnown, printState, printChips, statusPanel } =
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

  // A layout the selection does not offer (another registry's trial) falls back to the default.
  const sheetLayout = offeredLayoutOptions(report, trialOptions, trialId)?.some(
    option => option.value === layout
  )
    ? layout
    : 'full';

  const { handlePrint, handleDownload } = useReportPrintAction({
    showName: show?.name,
    trial: trialOptions.find(option => option.id === trialId),
    classData: classOptions.find(option => option.id === classId),
    layout: sheetLayout,
    reportType,
    judgeBlock,
    printReadiness,
    judgeDayNotFoundMessage: judgeDay.notFoundMessage,
    iframeRef,
    paperworkDescriptor,
    printStatusKnown,
    printStatusUnavailable,
    printState,
    user,
  });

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
  const hasNoTrialsToPrint = dataState === 'ready' && reportHasNoTrials(report, trials);
  // A report whose output is its entries, with none in this selection: the preview says so.
  const hasNothingToPrint =
    !judgeBlock &&
    // A linked judge day that is not in the show keeps its own refusal on Print (MYK9-1036).
    !judgeDay.notFoundMessage &&
    printReadiness.state === 'ready' &&
    reportHasNothingToPrint({
      report,
      dataReady: true,
      ...{ trialId, classId, dogId },
      trials: trials as DbTrial[] | null | undefined,
      classes: previewClasses as DbClass[] | null | undefined,
      entries: previewEntries as DbEntry[] | null | undefined,
    });
  // Print is off exactly when a notice explains why; this is the id of the one the preview shows.
  const noticeId = printDisabledNoticeId(isForeignReport, hasNoTrialsToPrint, hasNothingToPrint);
  const officialPdfAction = isForeignReport
    ? undefined
    : downloadAction && judgeBlock
      ? { ...downloadAction, disabled: true, disabledReason: judgeBlock }
      : downloadAction;

  // Armband labels pick their own day, range and dog inside the preview, so a trial and class
  // line here would promise a scope the labels do not use. A report with no Print (foreign
  // registry, no trials, nothing entered) promises nothing. Download-only forms get no line at all: each form's
  // own config decides what its PDF holds, so a line built from the page picks cannot match it
  // (Codex rounds 3-4); the Download button's own label and hint speak for it.
  const scopeParts =
    report &&
    !isTrialFeesView &&
    !isPacketView &&
    reportType !== 'armband-labels' &&
    !isForeignReport &&
    !hasNoTrialsToPrint &&
    !hasNothingToPrint &&
    !report.pdfOnly
      ? describePrintScope({
          report,
          showName: show?.name ?? currentShow?.name,
          trialId,
          classId,
          dogId,
          trials: trialOptions,
          classes: classOptions,
          dogLabel: dogOptions.find(dog => dog.id === dogId)?.callName,
          judgeDayLabel:
            judgeDay.control && judgeDay.control.value !== judgeDay.control.options[0]?.key
              ? judgeDay.control.selectedLabel
              : undefined,
        })
      : undefined;

  return (
    // px-4: this project's `.container` compiles to width + max-widths only,
    // with no horizontal padding, and nothing up the tree supplies any -- so at
    // 375px the heading and the packet card sat flush against both edges.
    <div className="container mx-auto flex flex-col px-4 py-6">
      <ShowDeskReturnLink showId={showId} className="mb-2 self-start" />
      {/* No intro line (MYK9-3251): the list and the selected report say what to do, and the
          height goes to the preview. */}
      <h1 className="mb-4 text-xl font-bold tracking-tight">Reports</h1>

      {/* MYK9-3251: list left (about a third), selected report, actions and preview right. On a
          phone one pane shows at a time; the list stays mounted so its search and spot survive. */}
      <div className="lg:grid lg:grid-cols-[minmax(300px,1fr)_2fr] lg:items-start lg:gap-6">
        <div ref={reportListRef} className={cn(pane.showing === 'report' && 'hidden lg:block')}>
          <ReportPicker
            reportType={reportType}
            trialId={trialPick.listTrialId}
            trials={trialOptions}
            showPhase={showTimePhase}
            printChips={printChips}
            favoriteIds={favorites.ids}
            onToggleFavorite={favorites.toggle}
            onSelect={value => {
              handleReportTypeChange(value);
              // A laptop keeps focus on the list, beside the preview. A phone opens the report
              // pane and lands on its controls once the pane is shown.
              if (isDesktop) {
                pane.revealReport();
                return;
              }
              pane.openReport();
              queueMicrotask(() => focusControls({ scroll: false }));
            }}
          />
        </div>

        <section
          ref={reportPaneRef}
          tabIndex={-1}
          aria-label="Selected report"
          className={cn(
            'min-w-0 scroll-mt-4 focus:outline-none',
            pane.showing === 'list' && 'hidden lg:block'
          )}
        >
          <SelectedReportHeader
            report={report}
            showId={linkShowId}
            scopeParts={scopeParts}
            financialView={financialView}
            onFinancialViewChange={setFinancialView}
            onChangeReport={pane.backToList}
          />

          {isTrialFeesView && (
            <TrialFinancialsCard
              trialId={financialsTrialId}
              trials={trialOptions}
              onPickTrial={setFinancialsTrialId}
            />
          )}
          {isPacketView && (
            <BeforeTrialPacketCard
              showId={linkShowId}
              visible={isDesktop || pane.showing === 'report'}
            />
          )}
          {/* Hidden, not unmounted, behind the trial view: switching back keeps the built preview. */}
          <div
            className={cn((isTrialFeesView || isPacketView) && 'hidden')}
            data-testid="report-workspace"
          >
            <ReportPrintStatus hasDescriptor={Boolean(paperworkDescriptor)} {...statusPanel} />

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
                trialChoices={trialChoice.options}
                offersAllTrials={trialChoice.offersAll}
                classes={classOptions}
                dogs={dogOptions}
                dogsUnavailable={dogOptionsUnavailable}
                onTrialChange={handleTrialChange}
                onClassChange={handleClassChange}
                onDogChange={setDogId}
                onSortChange={setSortOrder}
                layout={sheetLayout}
                onLayoutChange={setLayout}
                onPrint={handlePrint}
                onDownload={report?.layoutOptions ? handleDownload : undefined}
                printDisabled={noticeId !== undefined}
                printNoticeId={noticeId}
                officialPdfAction={officialPdfAction}
                judgeDay={
                  judgeDay.control && { ...judgeDay.control, onChange: handleJudgeDayChange }
                }
              />
            </div>

            {/* The report iframe is a fixed 8.5in (letter) page: narrower than that, it scrolls
                  sideways inside this box, never the page. `w-fit mx-auto` keeps its left edge
                  reachable when it overflows. */}
            <div className="mt-4 overflow-x-auto">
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
                layout={sheetLayout}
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
        </section>
      </div>
    </div>
  );
}
