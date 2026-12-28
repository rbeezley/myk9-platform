import { useId, useMemo } from 'react';
import { Circle } from 'lucide-react';
import { useQueries } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';

import { useQueryOnlineStatus } from '@/hooks/guestServerRead';
import { judgeRecordPreviewOptions } from '@/features/show-map/cockpit/trialPacket/judgeRecordDelivery';
import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsJudgeRecordRow } from './ResultsJudgeRecordRow';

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
    })),
  });
  const dayKeyByClassId = useMemo(
    () => new Map(rows.map(row => [row.id, row.judgeDayKey])),
    [rows]
  );
  // A count is only worth showing once every answer it rests on is in and current: after a failed
  // refresh the query still holds the old answer, which may be from before a send.
  const counted = records.every(
    (record, index) =>
      !record.ready ||
      !record.judgeId ||
      (previews[index]?.data !== undefined && !previews[index]?.isError)
  );
  // Initials can be undone after a send: a cached answer then does not count.
  const sent = records.filter(
    (record, index) => record.ready && previews[index]?.data?.lastSentAt
  ).length;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3
          id={headingId}
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          Email judges their scores
        </h3>
        {records.length > 0 && counted && (
          <span className="text-sm text-muted-foreground">{`${sent} of ${records.length} sent`}</span>
        )}
      </div>
      <ul className="divide-y divide-border rounded-lg border bg-card">
        {records.length === 0 && (
          <li className="flex min-h-14 items-center gap-3 px-3 py-2 text-sm">
            <Circle className="h-5 w-5 flex-none text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Set a judge on Show Desk first.</span>
          </li>
        )}
        {records.map((record, index) => {
          const preview = previews[index];
          const dayKey = dayKeyByClassId.get(record.review.classes[0]?.classId ?? '');
          return (
            <ResultsJudgeRecordRow
              key={record.key}
              record={record}
              preview={preview?.isError ? undefined : preview?.data}
              failed={preview?.isError ?? false}
              offline={!online || preview?.fetchStatus === 'paused'}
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
