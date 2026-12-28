import { useId, useMemo } from 'react';
import { Circle } from 'lucide-react';
import { useQueries } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';

import { useQueryOnlineStatus } from '@/hooks/guestServerRead';
import { judgeRecordPreviewOptions } from '@/features/show-map/cockpit/trialPacket/judgeRecordDelivery';
import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsJudgeRecordRow, type JudgeRecordRead } from './ResultsJudgeRecordRow';

/**
 * "Email judges their scores" on Finish (MYK9-3702): one line per judge per day, there before the
 * initials as well as after, so it never has to be found. Before the initials a line says what is
 * missing and goes to that judge's day; after them it opens the judge's scores, where the email is
 * sent. Each line reads the same preview answer as that panel (one query key), so the two agree.
 */
export function ResultsJudgeRecords({
  showId,
  rows,
  records,
  timeZone,
  onOpenRecord,
}: {
  showId: string;
  rows: readonly ResultsClassRow[];
  /** One per judge per day, in day order. */
  records: readonly JudgeRecord[];
  timeZone: string;
  onOpenRecord: (record: JudgeRecord) => void;
}) {
  const headingId = useId();
  const { search } = useLocation();
  const online = useQueryOnlineStatus();
  const previews = useQueries({
    queries: records.map(record => ({
      ...judgeRecordPreviewOptions({
        showId,
        judgeId: record.judgeId ?? '',
        day: record.day,
        poll: true,
      }),
      // Nothing to ask about a day the judge has not initialled.
      enabled: record.ready && Boolean(record.judgeId),
      refetchOnMount: 'always' as const,
    })),
  });
  // The one rule for trusting an answer: fetched while this list was open, online, and the last
  // fetch did not fail. Anything else is a saved answer that a send may have overtaken, so no line
  // shows it.
  const reads = records.map((record, index): JudgeRecordRead => {
    const preview = previews[index];
    if (!record.ready || !record.judgeId) return { status: 'none' };
    if (!online || preview?.fetchStatus === 'paused') return { status: 'offline' };
    if (preview?.isError) return { status: 'failed' };
    return preview?.data && preview.isFetchedAfterMount
      ? { status: 'confirmed', answer: preview.data }
      : { status: 'checking' };
  });
  const dayKeyByClassId = useMemo(
    () => new Map(rows.map(row => [row.id, row.judgeDayKey])),
    [rows]
  );
  // A total is a claim about every line, so it shows only when every line has a trusted answer. A
  // day without initials is never asked about, and may still have been emailed before an undo.
  const counted = records.length > 0 && reads.every(read => read.status === 'confirmed');
  const sent = reads.filter(read => read.status === 'confirmed' && read.answer.lastSentAt).length;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3
          id={headingId}
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          Email judges their scores
        </h3>
        {counted && (
          <span className="text-sm text-muted-foreground">{`${sent} of ${records.length} sent`}</span>
        )}
      </div>
      <ul className="divide-y divide-border rounded-lg border bg-card">
        {records.length === 0 && (
          <li className="flex min-h-14 items-center gap-3 px-3 py-2 text-sm">
            <Circle className="h-5 w-5 flex-none text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">
              {rows.some(row => isUnsetJudgeName(row.judgeName))
                ? 'Set a judge on Show Desk first.'
                : 'A judge shows here once their classes have dogs entered.'}
            </span>
          </li>
        )}
        {records.map((record, index) => {
          const dayKey = dayKeyByClassId.get(record.review.classes[0]?.classId ?? '');
          return (
            <ResultsJudgeRecordRow
              key={record.key}
              record={record}
              read={reads[index] ?? { status: 'none' }}
              timeZone={timeZone}
              initialsLink={dayKey ? { search, dayKey } : null}
              onOpen={onOpenRecord}
            />
          );
        })}
      </ul>
    </section>
  );
}
