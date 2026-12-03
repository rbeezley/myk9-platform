import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { toast } from 'sonner';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { Button } from '@/components/ui/button';
import { printIframeAndWait } from '@/pages/secretary/ReportsPage/reportPreviewUtils';

import { formatJudgeDayDate } from '@/features/show-map/judgeDay';

import { buildJudgeRecords, type JudgeDay } from './judgeRecord';
import { buildJudgeReviews, reviewSummary, type ReviewEntryInfo } from './judgeReview';
import { ScoreHistoryNotice } from './ScoreHistoryNotice';
import { useJudgeCorrections } from './useJudgeCorrections';
import { useKeyedPdfs } from './useKeyedPdfs';
import { packetFileName, plural, savePacketPdf, usePacketFrame } from './usePacketFrame';

const ALL = 'all';

/**
 * The judge review packet (MYK9-1924 phase 2a): one results page per class for the judge to compare
 * with their scoresheets and initial, only that judge's classes, in the order they were judged.
 * The pages come from the Results rows, so they show exactly what Results shows. A score the
 * secretary changed after the judge submitted it is marked, from the score history. When the
 * history cannot be read the packet still prints, and a note says changed scores are not marked.
 * Opened for one day (MYK9-2693), it holds only that day's classes. When the print dialog closes,
 * `onPrinted` hears the judge-days the packet covered in full: a judge still judging is left out,
 * so a packet of results so far moves nothing on to "Record initials".
 */
export function JudgeReviewPanelBody({
  rows,
  entries,
  showName,
  timeZone,
  judgeKey,
  day = null,
  onPrinted,
}: {
  rows: readonly ResultsClassRow[];
  entries: readonly ReviewEntryInfo[];
  showName: string;
  timeZone: string;
  /** The judge the panel opened for, or null for every judge. */
  judgeKey: string | null;
  /** The trial day (`YYYY-MM-DD`) the panel opened for, or null for the whole show. */
  day?: string | null;
  /** The judge-days a printed packet covered in full, once the print dialog closes. */
  onPrinted?: (printed: readonly JudgeDay[]) => void;
}) {
  const dayRows = useMemo(
    () => (day ? rows.filter(row => row.trialDate === day) : rows),
    [rows, day]
  );
  const { audits, correctionsByEntryId, historySettled, historyUnavailable, historyPaused } =
    useJudgeCorrections(dayRows);
  const judges = useMemo(
    () =>
      historySettled
        ? buildJudgeReviews({ rows: dayRows, entryInfo: entries, correctionsByEntryId })
        : null,
    [historySettled, dayRows, entries, correctionsByEntryId]
  );
  const [attempt, setAttempt] = useState(0);
  const pdfs = useKeyedPdfs(judges, attempt, async () => {
    const { buildJudgeReviewPdf } = await import('./buildJudgeReviewPdf');
    return { build: judge => buildJudgeReviewPdf(judge, showName, timeZone) };
  });
  const [selected, setSelected] = useState<string>(judgeKey ?? ALL);
  const [printing, setPrinting] = useState(false);
  const judge = judges?.find(item => item.key === selected) ?? null;
  const bytes =
    pdfs.status === 'ready' ? (judge ? (pdfs.byKey.get(judge.key) ?? null) : pdfs.all) : null;
  const { frameRef, frameReady } = usePacketFrame(bytes);

  if (!judges)
    return <p className="p-4 text-sm text-muted-foreground">Getting the results ready…</p>;
  if (judges.length === 0) {
    return (
      <p className="p-4 text-sm">
        No judge has a finished class with results to review yet, so there is nothing to print.
      </p>
    );
  }
  const shown = judge ? [judge] : judges;
  const pageTotal = shown.reduce((sum, item) => sum + item.pageTotal + 1, 0);
  const notDone = shown.filter(item => !item.done);

  const print = async () => {
    if (!frameReady) return;
    setPrinting(true);
    try {
      const closed = await printIframeAndWait(frameRef);
      if (!closed) {
        toast('The packet is still building. It will be ready in a moment.');
        return;
      }
      const keys = new Set(shown.map(item => item.key));
      const printed = buildJudgeRecords({ rows: dayRows, entryInfo: entries, correctionsByEntryId })
        .filter(record => keys.has(record.judgeKey) && record.review.done)
        .map(record => ({ judgeKey: record.judgeKey, day: record.day }));
      if (printed.length > 0) onPrinted?.(printed);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-base">
        For <strong>{judge ? judge.judgeName : 'every judge'}</strong>
        {day ? `, ${formatJudgeDayDate(day)}` : ''}, one results page per class, in the order they
        judged.
      </p>
      {historyUnavailable && (
        <ScoreHistoryNotice paused={historyPaused} onRetry={() => void audits.refetch()} />
      )}
      {notDone.length > 0 && (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {notDone.map(item => item.judgeName).join(', ')} {notDone.length === 1 ? 'has' : 'have'}{' '}
          classes still running. Their pages will be incomplete.
        </p>
      )}
      {pdfs.status === 'error' && (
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
      <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
        <ul aria-label="Packets" className="flex flex-col gap-2">
          {[null, ...judges].map(item => {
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
                  <span className="block font-medium">{item ? item.judgeName : 'Every judge'}</span>
                  <span className="block text-muted-foreground">
                    {item
                      ? reviewSummary(item).split(' · ').slice(1).join(' · ')
                      : `${plural(judges.length, 'judge', 'judges')} · ${plural(
                          judges.reduce((sum, entry) => sum + entry.pageTotal, 0),
                          'page',
                          'pages'
                        )} to initial`}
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
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t bg-card px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {plural(shown.length, 'judge packet', 'judge packets')} ·{' '}
          {plural(pageTotal, 'sheet', 'sheets')}
        </span>
        <Button
          type="button"
          size="touch"
          disabled={printing || !frameReady}
          onClick={() => void print()}
        >
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
          {printing
            ? 'Printing…'
            : judge
              ? `Print ${judge.judgeName}'s results`
              : `Print all ${plural(judges.length, 'packet', 'packets')}`}
        </Button>
        <Button
          type="button"
          size="touch"
          variant="outline"
          disabled={!bytes}
          onClick={() =>
            bytes &&
            savePacketPdf(
              bytes,
              packetFileName([showName, 'results to initial', judge?.judgeName ?? null, day])
            )
          }
        >
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
          Save as PDF
        </Button>
      </div>
    </div>
  );
}
