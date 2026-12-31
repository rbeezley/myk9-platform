import { isResultFinal } from '@myk9/core';
import React, { useRef, useEffect, useMemo, useState } from 'react';
import ReactDOMServer from 'react-dom/server';
import { Button } from '@/components/ui/button';
import { renderReportToHtml } from '@/lib/reports/reportRenderer';
import { getReportById } from '@/lib/reports/reportRegistry';
import type { ReportDataSet, ReportProps } from '@/lib/reports/types';
import type { DbTrial, DbClass, DbEntry } from '@/types/database-mappings';
import type { Show } from '@/types/show-types';
import {
  buildShowReportProps,
  buildTrialReportProps,
  mapReportEntries,
  mapReportTrialFields,
} from './reportDataMapping';
import { getReportRenderingMode } from './reportRenderingMode';
import { omitHeldEntries } from './reportHeldEntries';
import { isStaticOfficialPdfReport } from '@/features/organization-forms/officialPdfReports';
import { NO_HOSTED_REPORT_DATA, type HostedReportData } from './useHostedReportData';
import { useBuiltReportPdf } from './useBuiltReportPdf';
import { REPORT_EMPTY_ATTR, releasePdfFrame, writeMarkupIntoFrame } from './reportPreviewFrame';
import { isReportForeignToScope, type TrialReportOption } from './reportScopedRegistries';
import { ForeignReportNotice } from './ForeignReportNotice';
import { NoTrialsNotice } from './NoTrialsNotice';
import { buildPages } from './reportPreviewPages';
import { reportRowPredicate } from '@/lib/reports/reportEntryPredicates';
import { reportNothingToPrintReason } from './reportEmptyState';
import { EmptyReportNotice } from './EmptyReportNotice';
import type { ReportDataState } from '@/hooks/queries/useReportData';
import { resolveClassJudgeName } from '@/utils/classJudgeDisplay';
import { officialFormJudgeBlock } from './reportJudgeGate';
import { JudgeBlockedNotice } from './JudgeBlockedNotice';

export interface ReportPreviewProps {
  reportType: string;
  show: Show | null | undefined;
  trials: DbTrial[] | null | undefined;
  classes: DbClass[] | null | undefined;
  entries: DbEntry[] | null | undefined;
  trialId: string;
  classId: string;
  dogId: string;
  sortOrder: string;
  layout?: string | undefined;
  isLoading: boolean;
  isError: boolean;
  /**
   * Why this is needed alongside isLoading/isError: `unavailable` is the state
   * where the app never got to ask. Without it the empty-entry branch below
   * reports "No entries found for this selection" — a claim about the class —
   * when the truth is a claim about the network.
   */
  dataState: ReportDataState;
  /**
   * Entry-form / judge-supply rows, fetched by the page (MYK9-280) and gated by
   * the same readiness rule as the report rows (MYK9-721).
   */
  hosted?: HostedReportData;
  /** MYK9-1009: false when the catalog's owner address / date of birth read did not complete. */
  catalogProfilesReadComplete?: boolean;
  /**
   * Whether a download button EXISTS for this report and trial, regardless of
   * whether it is currently pressable.
   *
   * This must not be `!disabled`. `disabled` is true for several unrelated
   * reasons -- no trial picked yet (the default), a dog list still loading,
   * data not current -- and only ONE of them is a registry mismatch. Keying the
   * "this form does not match the registry" copy off `disabled` printed that
   * claim on first load for all eleven download-only reports, contradicting the
   * "Pick a trial above" line in the controls bar three inches higher. A true
   * registry mismatch is distinguishable: the hook returns no action at all.
   */
  hasDownloadAction?: boolean;
  /** Why the download is not pressable yet, when one exists. */
  downloadBlockedReason?: string | undefined;
  onRetry?: () => void;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
}

export function ReportPreview({
  reportType,
  show,
  trials,
  classes,
  entries,
  trialId,
  classId,
  dogId,
  sortOrder,
  layout,
  isLoading,
  isError,
  dataState,
  hosted = NO_HOSTED_REPORT_DATA,
  catalogProfilesReadComplete = true,
  hasDownloadAction = false,
  downloadBlockedReason,
  onRetry,
  iframeRef: externalIframeRef,
}: ReportPreviewProps) {
  const internalIframeRef = useRef<HTMLIFrameElement>(null);
  const iframeRef = externalIframeRef ?? internalIframeRef;
  const report = getReportById(reportType);
  const [pdfRetryKey, setPdfRetryKey] = useState(0);

  // The check-in sheet and scoresheet render from the shared trial-packet PDF
  // renderer (`report.buildPdf`) instead of a React component, so the paper
  // is byte-identical to the emergency packet's. Built the same way as the
  // `pages` used below for the ordinary class-mode markup path.
  const pdfDataSet = useMemo<ReportDataSet | null>(() => {
    if (!report?.buildPdf || !show || isLoading || isError) return null;
    const pages = buildPages(trialId, classId, trials, classes, entries);
    if (pages.length === 0) return null;
    return { show, pages };
  }, [report, show, isLoading, isError, trialId, classId, trials, classes, entries]);

  const pdfResult = useBuiltReportPdf(pdfDataSet, report, sortOrder, pdfRetryKey, layout);
  // The renderer (and jsPDF) loads on demand, so a new selection has no bytes for a moment.
  const isBuildingPdf = Boolean(report?.buildPdf && pdfDataSet && !pdfResult);

  // Renders the built PDF into the same iframe the markup path uses. Revokes
  // the previous object URL on every change and on unmount so a re-render
  // (new trial/class/sort selection) doesn't leak a blob.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    if (!pdfResult?.bytes) {
      // No PDF for this selection. If a blob from the PREVIOUS report is still
      // loaded, the frame keeps displaying it -- and `handlePrint` prints this
      // same frame, so the secretary would print the wrong document. The markup
      // effect below reclaims the frame for markup reports; this branch covers
      // the case it returns early on: a `buildPdf` report that produced no pages.
      if (report?.buildPdf) releasePdfFrame(iframe);
      return;
    }
    // `Uint8Array.buffer` types as `ArrayBufferLike` (it could back onto a
    // `SharedArrayBuffer`), which `BlobPart` rejects — copy into a
    // known-plain `ArrayBuffer` first, same pattern as
    // `deliverEmergencyTrialPacket.ts`'s `bytesToBlob`.
    const copy = new Uint8Array(pdfResult.bytes.byteLength);
    copy.set(pdfResult.bytes);
    const blob = new Blob([copy.buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    iframe.src = url;
    return () => URL.revokeObjectURL(url);
  }, [pdfResult, report, iframeRef]);

  // MYK9-280: resolved by the page, where the providers live, because the
  // report components are rendered into a detached tree by renderToStaticMarkup.
  const { entryFormData, judgeSupplies, waitlist, hospitalityPlan, formMoney, officials } = hosted;
  const { deskPaymentsOnDevice, refundsWaiting } = hosted;
  const { hostedState, exhibitorPasscode } = hosted;
  // MYK9-721: an online refetch means the rows on screen are being replaced.
  // The frame stays mounted (so it keeps its ref and scroll) but hidden, so the
  // previous answer is never shown as if it were current.
  const isRefreshing = dataState === 'refreshing' || hostedState === 'refreshing';
  const judgeBlock = officialFormJudgeBlock(reportType, show, trials, classes, trialId, classId);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    // A mark from the previous selection must not answer for this one while it loads.
    iframe.removeAttribute(REPORT_EMPTY_ATTR);
    if (isLoading || isError || !show) return;
    if (!report || judgeBlock) return;
    // Rendered by the PDF pipeline above instead — never build markup for it.
    if (report.buildPdf) return;
    // Markup is written into the iframe once per change. Building it before the
    // hosted fetch settles would bake the empty state in permanently.
    if (hostedState !== 'ready') return;

    const renderingMode = getReportRenderingMode(report);

    let combinedMarkup: string;

    if (renderingMode === 'show') {
      const props = buildShowReportProps({
        report,
        show,
        trials: trials ?? [],
        classes: classes ?? [],
        entries: entries ?? [],
        trialId,
        classId,
        dogId,
        sortOrder,
        ...(entryFormData ? { entryFormData } : {}),
        ...(judgeSupplies ? { judgeSupplies } : {}),
        ...(waitlist ? { waitlist } : {}),
        ...(hospitalityPlan ? { hospitalityPlan } : {}),
        ...(formMoney ? { formMoney } : {}),
        ...(deskPaymentsOnDevice ? { deskPaymentsOnDevice } : {}),
        ...(refundsWaiting ? { refundsWaiting } : {}),
        ...(exhibitorPasscode ? { exhibitorPasscode } : {}),
        ...(catalogProfilesReadComplete ? {} : { catalogProfilesReadComplete: false }),
      });
      const ReportComponent = report.component;
      combinedMarkup = ReactDOMServer.renderToStaticMarkup(<ReportComponent {...props} />);
    } else if (renderingMode === 'trial') {
      // One render call per trial — all that trial's entries combined
      const targetTrials =
        trialId === 'all' ? (trials ?? []) : (trials ?? []).filter(t => t.id === trialId);

      combinedMarkup = buildTrialReportProps({
        show,
        trials: targetTrials,
        classes,
        entries,
        scope: { kind: 'show', showId: show.id },
        sortOrder,
        ...(report.excludesHeldEntries ? { omitHeldEntries: true } : {}),
        ...(officials ? { officials } : {}),
      })
        .map(props => {
          const ReportComponent = report.component;
          return ReactDOMServer.renderToStaticMarkup(<ReportComponent {...props} />);
        })
        .join('');
    } else {
      // Existing class-mode rendering (unchanged)
      const pages = buildPages(trialId, classId, trials, classes, entries);
      if (pages.length === 0) return;

      const ReportComponent = report.component;
      const isRow = reportRowPredicate(report.id) ?? (() => true);
      combinedMarkup = pages
        .map(({ trial, classData, entries: pageEntries }) => {
          const props: ReportProps = {
            showId: show.id,
            showName: show.name ?? '',
            trial: {
              ...mapReportTrialFields(trial),
              judgeName: resolveClassJudgeName(classData, show.assignedJudges ?? []),
            },
            classData: {
              element: classData.element ?? '',
              level: classData.level ?? '',
              section: classData.section ?? '',
              timeLimitSeconds: classData.time_limit_seconds,
              areaCount: classData.num_areas,
              hidesText: classData.num_hides ? String(classData.num_hides) : null,
              distractionsText: classData.distraction_count
                ? String(classData.distraction_count)
                : null,
              resultsFinal: isResultFinal(
                classData.results_released_at,
                classData.judge_signed_off_at
              ),
            },
            entries: omitHeldEntries(
              mapReportEntries(pageEntries, trial, classData, show.assignedJudges ?? []),
              report.excludesHeldEntries
            ),
            sortOrder,
            organization: show.organization ?? undefined,
            ...(dogId !== 'all' ? { dogId } : {}),
          };
          // MYK9-3689: a class with no dog to list prints no sheet.
          if (!props.entries?.some(isRow)) return '';
          return ReactDOMServer.renderToStaticMarkup(<ReportComponent {...props} />);
        })
        .join('');
    }

    const html = renderReportToHtml(combinedMarkup);
    if (!combinedMarkup.trim()) iframe.setAttribute(REPORT_EMPTY_ATTR, 'true');

    return writeMarkupIntoFrame(iframe, html, () => {
      if (iframe.contentDocument?.body) {
        iframe.style.height = iframe.contentDocument.body.scrollHeight + 'px';
      }
    });
  }, [
    reportType,
    report,
    show,
    trials,
    classes,
    entries,
    trialId,
    classId,
    dogId,
    sortOrder,
    isLoading,
    isError,
    iframeRef,
    // MYK9-280: without these the preview keeps the markup it built BEFORE the
    // hosted fetch resolved — a permanently blank entry form.
    entryFormData,
    judgeSupplies,
    waitlist,
    hospitalityPlan,
    formMoney,
    deskPaymentsOnDevice,
    refundsWaiting,
    exhibitorPasscode,
    officials,
    hostedState,
    catalogProfilesReadComplete,
    judgeBlock,
  ]);

  // Checked FIRST. With no show there is no showId, so the trials query is
  // `enabled: false` and reports isPending forever -- which reads as 'loading'
  // and would leave the page spinning indefinitely with no error and no retry.
  // No show is a settled answer, not a pending one.
  if (!show) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center p-8 text-center text-muted-foreground"
      >
        {/* Not "Select a show": the route already carries the show id and this
            page has no show picker, so that instruction named an action the
            secretary had no way to take. */}
        This show could not be loaded, so there is nothing to build a report from.
      </div>
    );
  }

  if (
    report &&
    isReportForeignToScope(report.id, (trials ?? []) as unknown as TrialReportOption[], trialId)
  ) {
    return <ForeignReportNotice reportName={report.name} />;
  }

  if (dataState === 'unavailable') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-3 p-8 text-center"
      >
        <p className="font-medium">This show's entries could not be checked.</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          There is no connection right now, so the app has not been able to ask how many dogs are
          entered. That is different from the class being empty. Reconnect and this will fill in.
        </p>
        {onRetry && (
          <Button type="button" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  if (hostedState === 'unavailable') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-3 p-8 text-center"
      >
        <p className="font-medium">This report's details could not be checked.</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          There is no connection right now, and this report needs details that are not stored on
          this device. That is different from there being nothing to print. Reconnect and this will
          fill in.
        </p>
      </div>
    );
  }

  if (isLoading || hostedState === 'loading' || hostedState === 'stale') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center p-8 text-muted-foreground"
      >
        Loading report data…
      </div>
    );
  }

  if (isError || hostedState === 'error') {
    return (
      <div
        role="status"
        aria-live="assertive"
        className="flex flex-col items-center justify-center gap-3 p-8 text-center text-destructive"
      >
        <p>We could not load the report data.</p>
        <p className="max-w-prose text-sm">
          This show may not have finished downloading to this device. Stay online, wait a moment and
          try again. Once it has downloaded, it prints offline too.
        </p>
        {onRetry && (
          <Button type="button" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  if (judgeBlock) return <JudgeBlockedNotice message={judgeBlock} />;

  // Registry forms with no HTML rendering. Say so, rather than leaving a blank
  // page that reads as "still loading" and a Print button that produces blank
  // paper. The Download button in the controls bar above is the real action.
  if (report?.pdfOnly) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-2 p-8 text-center"
      >
        <p className="font-medium">{report.name} is a downloadable form.</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          {!hasDownloadAction
            ? 'This form belongs to a different registry than the trial you have selected, so there is nothing to download. Pick the trial it belongs to, or choose a different form.'
            : downloadBlockedReason
              ? `There is no on-screen preview for this one; it downloads as a filled PDF. ${downloadBlockedReason}`
              : isStaticOfficialPdfReport(reportType)
                ? 'This one has no fillable fields. Use the download button above to get a blank copy of the registry’s own form, then fill it in by hand.'
                : 'There is no on-screen preview for this one. Use the download button above to get the registry’s own form with your trial’s details already filled in, then print it from your PDF reader.'}
        </p>
      </div>
    );
  }

  const renderingMode = report ? getReportRenderingMode(report) : 'class';

  if (renderingMode === 'trial' && (trials ?? []).length === 0) {
    return <NoTrialsNotice reportName={report?.name ?? 'report'} />;
  }

  // `rendersWithoutEntries` reports are about the trial's classes, not its entries, so the
  // generic empty state would suppress the very explanation they exist to give.
  const nothingToPrint = reportNothingToPrintReason({
    report,
    dataReady: !isLoading,
    trialId,
    classId,
    trials,
    classes,
    entries,
    dogId,
  });
  if (nothingToPrint) return <EmptyReportNotice reason={nothingToPrint} />;

  if (report?.buildPdf && pdfResult?.error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-3 p-8 text-center text-destructive"
      >
        <p>This report could not be generated: {pdfResult.error}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setPdfRetryKey(key => key + 1)}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div
      className="max-w-full overflow-x-auto rounded-lg border border-border bg-muted p-2"
      aria-label="Report preview scroll area"
      aria-busy={isRefreshing}
      role="region"
      tabIndex={0}
    >
      {isRefreshing && (
        <p role="status" aria-live="polite" className="p-2 text-sm text-muted-foreground">
          Updating the report with the latest changes…
        </p>
      )}
      {!isRefreshing && isBuildingPdf && (
        <p role="status" aria-live="polite" className="p-2 text-sm text-muted-foreground">
          Building the sheet…
        </p>
      )}
      <div className="min-w-[8.5in]">
        <iframe
          ref={iframeRef}
          title="Report Preview"
          className="bg-white shadow-lg"
          style={{
            width: '8.5in',
            minHeight: '11in',
            border: 'none',
            visibility: isRefreshing ? 'hidden' : 'visible',
          }}
        />
      </div>
    </div>
  );
}
