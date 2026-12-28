import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer } from 'lucide-react';
import { toast } from 'sonner';

import { SlideOverPanel } from '@/components/panels';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useReportData } from '@/hooks/queries/useReportData';
import { resolvePrintReadiness } from '@/pages/secretary/ReportsPage/reportReadinessCopy';
import { printIframeAndWait } from '@/pages/secretary/ReportsPage/reportPreviewUtils';
import type { ReportDbEntry } from '@/lib/reports/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';

import { voidPaperworkPrint } from '../paperworkPrintActions';
import { ChangedSinceNote } from './ChangedSinceNote';
import { EarlierTrialNote } from './EarlierTrialNote';
import { useChangedPacket } from './useChangedPacket';
import { useCoverJoinCodes } from './useCoverJoinCodes';
import { AfterShowPanelBody } from './AfterShowPanelBody';
import { JudgeRecordPanelBody } from './JudgeRecordPanelBody';
import { JudgeReviewPanelBody } from './JudgeReviewPanelBody';
import type { JudgeDay } from './judgeRecord';
import type { ReviewEntryInfo } from './judgeReview';
import { collateTrialPacket } from './collateTrialPacket';
import { formatCoverDate } from './judgeCoverDate';
import { SavedCopySection } from './SavedCopySection';
import { useShowStore } from '@/store/showStore';
import { recordTrialPacketPrint, type TrialPacketPrintRecords } from './recordTrialPacketPrint';
import { packetFileName, plural, savePacketPdf, usePacketFrame } from './usePacketFrame';
import { useTrialPacketPdfs } from './useTrialPacketPdfs';

const ALL = 'all';

/** What the judge review packet needs from Results: its rows, the entries behind them, the clock. */
export interface JudgeReviewSource {
  rows: readonly ResultsClassRow[];
  entries: readonly ReviewEntryInfo[];
  showName: string;
  timeZone: string;
  /** The judge the panel opened for, or null for every judge. */
  judgeKey: string | null;
  /** The trial day the panel opened for (`YYYY-MM-DD`), or null for the whole show. */
  day?: string | null;
  /** The judge-days a printed packet covered in full, once the print dialog closes. */
  onPrinted?: (printed: readonly JudgeDay[]) => void;
}

/** The judge's scores: one judge on one day, from the same Results rows. */
export interface JudgeRecordSource extends Omit<
  JudgeReviewSource,
  'judgeKey' | 'day' | 'onPrinted'
> {
  judgeKey: string;
  /** The trial day, `YYYY-MM-DD`. */
  day: string;
}

export type TrialPacketPanelProps = { open: boolean; showId: string; onClose: () => void } & (
  | {
      mode?: 'before-trial';
      trialId: string;
      /** Open on the judge who has these classes (MYK9-3662), else on every packet. */
      initialClassIds?: readonly string[] | undefined;
    }
  | { mode: 'after-show'; trialId: string }
  | { mode: 'judge-review'; review: JudgeReviewSource }
  | { mode: 'judge-record'; record: JudgeRecordSource }
);

const PANEL_TITLES = {
  'before-trial': 'Print before-trial packet',
  'after-show': 'Print after-show packet',
  'judge-review': 'Print results for initials',
  'judge-record': "Judge's scores",
} as const;

/**
 * The Show Desk "Print paperwork" panel at trial scope (MYK9-1924 phase 1): one packet per judge,
 * each a cover sheet and then, class by class, the check-in sheet and the scoresheets. The same
 * check-in and score sheet renderers, and the same per-class print records, as printing one class.
 * Phase 2a opens the same panel from Results for the judge review packet and the after-show packet.
 * Nothing here blocks: a note sits beside a working Print button.
 */
export function TrialPacketPanel(props: TrialPacketPanelProps) {
  const { open, showId, onClose } = props;
  const mode = props.mode ?? 'before-trial';
  // At the app root for the same reason ClassPrintPanel is: a sticky ancestor is its own stacking context.
  return createPortal(
    <SlideOverPanel
      open={open}
      onClose={onClose}
      title={PANEL_TITLES[mode]}
      size="xl"
      className="md:max-w-4xl"
    >
      {open && props.mode === 'judge-review' && <JudgeReviewPanelBody {...props.review} />}
      {open && props.mode === 'judge-record' && (
        <JudgeRecordPanelBody showId={showId} {...props.record} />
      )}
      {open && props.mode === 'after-show' && (
        <AfterShowPanelBody showId={showId} trialId={props.trialId} />
      )}
      {open &&
        props.mode !== 'judge-review' &&
        props.mode !== 'judge-record' &&
        props.mode !== 'after-show' && (
          <TrialPacketBody
            showId={showId}
            trialId={props.trialId}
            initialClassIds={props.initialClassIds}
          />
        )}
    </SlideOverPanel>,
    document.getElementById('root') ?? document.body
  );
}

function TrialPacketBody({
  showId,
  trialId,
  initialClassIds,
}: {
  showId: string;
  trialId: string;
  initialClassIds?: readonly string[] | undefined;
}) {
  const { user } = useAuthContext();
  const { show: currentShow } = useFastShowDetails(showId);
  // MYK9-2112: the "Paper fallback packet" switch, read live so a flip in Edit show applies at
  // once. An unknown value counts as on, matching the column default.
  const liveUsesPaperPacket = useShowStore(
    state => state.shows.find(candidate => candidate.id === showId)?.usesPaperPacket
  );
  const usesPaperPacket = (liveUsesPaperPacket ?? currentShow?.usesPaperPacket) !== false;
  const { show, trials, classes, entries, dataState, refetch } = useReportData({
    show: currentShow,
    trialId,
    classId: 'all',
    catalogNumbers: false,
    needsSavedCopy: false,
  });
  const readiness = resolvePrintReadiness(dataState, 'ready');
  // The rows the sheets print from, which are also the rows the PDF below is built from.
  const printedSheets = useMemo(
    () => ({
      trials: (trials ?? []) as unknown as DbTrial[],
      classes: (classes ?? []) as unknown as DbClass[],
      entries: (entries ?? []) as unknown as ReportDbEntry[],
    }),
    [classes, entries, trials]
  );
  // A freshly opened panel never prints cached rows: a run-order change does not invalidate them.
  useEffect(() => {
    void refetch();
    // Once per open; `refetch` is a new function every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fullPacket = useMemo(
    () =>
      readiness.state === 'ready' && show
        ? collateTrialPacket({
            show,
            trials: (trials ?? []) as DbTrial[],
            classes: (classes ?? []) as DbClass[],
            entries: (entries ?? []) as DbEntry[],
            trialId,
          })
        : null,
    [readiness.state, show, trials, classes, entries, trialId]
  );
  // "Only what needs printing": judged from the same replicated print records the class cards read,
  // so it works offline.
  const view = useChangedPacket({
    showId,
    fullPacket,
    classes: (classes ?? []) as DbClass[],
    entries: (entries ?? []) as DbEntry[],
    printedSheets,
    printedSheetsSettled: dataState === 'ready',
    assignedJudges: show?.assignedJudges,
  });
  const { packet, onlyNeed, emptyView } = view;
  const [attempt, setAttempt] = useState(0);
  // MYK9-3705: a QR code only for judges with a class scored on a phone, judged on the whole
  // trial even when only the changed classes print.
  // Known limit: a print record does not remember the code, so replacing a code does not mark the
  // cover as needing a reprint (that needs a new column). The replace dialog says so instead.
  const liveUsesDeviceScoring = useShowStore(
    state => state.shows.find(candidate => candidate.id === showId)?.usesDeviceScoring
  );
  const usesDeviceScoring = liveUsesDeviceScoring ?? currentShow?.usesDeviceScoring;
  const joinCodes = useCoverJoinCodes(showId, fullPacket?.judges ?? [], usesDeviceScoring);
  const pdfs = useTrialPacketPdfs(
    emptyView ? null : packet,
    show?.name ?? '',
    attempt,
    joinCodes.codes
  );
  const [chosenJudge, setSelected] = useState<string | null>(null);
  // Opened from a judge's menu (MYK9-3662): their packet, until another is chosen.
  const pickedJudge =
    chosenJudge ??
    fullPacket?.judges.find(item =>
      item.classes.some(cls => initialClassIds?.includes(cls.classId))
    )?.key ??
    ALL;
  const selected = packet?.judges.some(item => item.key === pickedJudge) ? pickedJudge : ALL;
  // A judge with nothing left to print in the narrowed view is named, never silently swapped.
  const nothingForJudge =
    pickedJudge !== ALL && selected === ALL && onlyNeed && !emptyView
      ? (fullPacket?.judges.find(item => item.key === pickedJudge) ?? null)
      : null;
  const [printing, setPrinting] = useState(false);
  const [printed, setPrinted] = useState<(TrialPacketPrintRecords & { label: string }) | null>(
    null
  );

  const judge = packet?.judges.find(item => item.key === selected) ?? null;
  const bytes =
    pdfs.status === 'ready' ? (judge ? (pdfs.byJudgeKey.get(judge.key) ?? null) : pdfs.all) : null;
  const printedJudges = judge ? [judge] : (packet?.judges ?? []);
  const withoutQr = joinCodes.missing.filter(name =>
    printedJudges.some(item => item.judgeName === name)
  );

  const { frameRef, frameReady } = usePacketFrame(bytes);

  const sheetTotal = printedJudges.reduce((sum, item) => sum + item.sheetTotal, 0);
  const subject = judge ? `${judge.judgeName ?? 'No judge assigned'}'s packet` : null;
  const printLabel = judge
    ? `Print ${judge.judgeName ?? 'No judge assigned'}'s packet`
    : `Print all ${plural(packet?.judges.length ?? 0, 'packet', 'packets')}`;

  const print = async () => {
    if (!packet || !frameReady) return;
    setPrinting(true);
    try {
      const closed = await printIframeAndWait(frameRef);
      if (!closed) {
        toast('The packet is still building. It will be ready in a moment.');
        return;
      }
      if (!user) return;
      const result = await recordTrialPacketPrint({
        showId,
        trialId,
        classIds: printedJudges.flatMap(item => item.classes.map(cls => cls.classId)),
        classes: (classes ?? []) as DbClass[],
        entries: (entries ?? []) as DbEntry[],
        printedSheets,
        assignedJudges: show?.assignedJudges,
        user,
      });
      if (result.failedClassIds.length > 0) {
        toast.error(
          `${plural(result.failedClassIds.length, 'class', 'classes')} could not be recorded as printed. Try Print again.`
        );
      }
      setPrinted({
        ...result,
        label: subject
          ? `${plural(result.classCount, 'class', 'classes')} marked as printed (${subject})`
          : onlyNeed
            ? `${plural(result.classCount, 'class', 'classes')} marked as printed with ${packet.trialLabel}`
            : `All ${plural(result.classCount, 'class', 'classes')} marked as printed with ${packet.trialLabel}`,
      });
    } finally {
      setPrinting(false);
    }
  };

  const undo = async () => {
    if (!printed || !user) return;
    for (const recordId of printed.recordIds) {
      await voidPaperworkPrint({
        recordId,
        user,
        reason: 'Undid print record',
        failureMessage: 'Could not undo that. The sheet is still marked printed.',
      });
    }
    setPrinted(null);
  };

  // Saving a PDF marks nothing as printed.
  const save = () => {
    if (!bytes || !packet) return;
    savePacketPdf(
      bytes,
      packetFileName([
        show?.name ?? null,
        packet.trialLabel,
        judge ? (judge.judgeName ?? 'No judge assigned') : null,
      ])
    );
  };

  if (readiness.blockedMessage) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">
        <span>{readiness.blockedMessage}</span>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!packet) return <p className="p-4 text-sm text-muted-foreground">Getting the trial ready…</p>;
  if (packet.judges.length === 0 && !emptyView) {
    return (
      <p className="p-4 text-sm">
        {packet.trialLabel} has no dogs entered yet, so there is nothing to print.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-base">
        For{' '}
        <strong>
          {[packet.trialLabel, formatCoverDate(packet.trial.date)].filter(Boolean).join(' · ')}
        </strong>
        , collated <strong>by judge</strong>, for <strong>every dog</strong>.
      </p>
      {packet.emptyClassCount > 0 && (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {plural(packet.emptyClassCount, 'class has', 'classes have')} no dogs yet and{' '}
          {packet.emptyClassCount === 1 ? 'is' : 'are'} left out.
        </p>
      )}
      {packet.cancelledClassCount > 0 && (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {plural(packet.cancelledClassCount, 'class is', 'classes are')} cancelled and{' '}
          {packet.cancelledClassCount === 1 ? 'is' : 'are'} left out.
        </p>
      )}
      <EarlierTrialNote showId={showId} trialId={trialId} trials={(trials ?? []) as DbTrial[]} />
      <ChangedSinceNote view={view} />
      {nothingForJudge && (
        <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {nothingForJudge.judgeName ?? 'No judge assigned'} has nothing that needs printing.
        </p>
      )}
      {!emptyView && (
        <p className="text-sm text-muted-foreground">
          Each packet holds a cover sheet, then for each class the check-in sheet and the
          scoresheets.
        </p>
      )}
      {!emptyView && withoutQr.length > 0 && (
        <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          No QR code on the cover sheet for {withoutQr.join(', ')}: the access code could not be
          read. Everything else prints as usual.
        </p>
      )}
      {!emptyView && pdfs.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>The packets could not be built.</span>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setAttempt(count => count + 1)}
          >
            Try again
          </Button>
        </div>
      )}
      {!emptyView && (
        <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
          <ul aria-label="Packets" className="flex flex-col gap-2">
            {[null, ...packet.judges].map(item => {
              const key = item?.key ?? ALL;
              const active = selected === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => setSelected(key)}
                    className={`min-h-11 w-full rounded-md border px-3 py-2 text-left text-sm ${active ? 'border-primary bg-primary/5' : ''}`}
                  >
                    <span className="block font-medium">
                      {item ? (item.judgeName ?? 'No judge assigned') : 'Every packet'}
                    </span>
                    <span className="block text-muted-foreground">
                      {item
                        ? `${plural(item.classes.length, 'class', 'classes')} · ${plural(item.dogTotal, 'dog', 'dogs')} · ${plural(item.sheetTotal, 'sheet', 'sheets')}`
                        : `${plural(packet.judges.length, 'judge packet', 'judge packets')} · ${plural(
                            packet.judges.reduce(
                              (sum, judgePacket) => sum + judgePacket.sheetTotal,
                              0
                            ),
                            'sheet',
                            'sheets'
                          )}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <iframe
            ref={frameRef}
            title="Packet preview"
            className="h-[60vh] w-full rounded-md border bg-white"
          />
        </div>
      )}
      {printed && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <span>{printed.label}</span>
          {printed.recordIds.length > 0 && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void undo()}
            >
              Undo
            </Button>
          )}
        </p>
      )}
      {usesPaperPacket && packet.trial.date && (
        <SavedCopySection showId={showId} trialDate={packet.trial.date} />
      )}
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t bg-card px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {emptyView
            ? 'Nothing to print.'
            : `${plural(printedJudges.length, 'judge packet', 'judge packets')} · ${plural(sheetTotal, 'sheet', 'sheets')}`}
        </span>
        <Button
          type="button"
          size="touch"
          disabled={emptyView || printing || !frameReady}
          onClick={() => void print()}
        >
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
          {printing ? 'Printing…' : emptyView ? 'Print' : printLabel}
        </Button>
        <Button
          type="button"
          size="touch"
          variant="outline"
          disabled={emptyView || !bytes}
          onClick={save}
        >
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
          Save as PDF
        </Button>
      </div>
    </div>
  );
}
