import { useEffect, useId, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';

import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import type { ResultsClassRow } from './buildResultsClassRows';
import { buildJudgeSignOffGroup, type JudgeSignOffGroup } from './judgeSignOffGroup';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import { ResultsJudgeDayRow } from './ResultsJudgeDayRow';
import { ResultsUnjudgedDayRow } from './ResultsUnjudgedDayRow';
import { JUDGE_DAYS_ANCHOR } from './resultsTabRoutes';

interface ResultsJudgeProgressProps {
  showId: string;
  rows: readonly ResultsClassRow[];
  /** One per judge per day (MYK9-1924 phase 2b), in day order. */
  records: readonly JudgeRecord[];
  /** The record keys (`judge key | day`) whose packet this page printed in full. */
  printed: ReadonlySet<string>;
  returnTo: string;
  pending: boolean;
  onPrint: (record: JudgeRecord) => void;
  onOpenRecord: (record: JudgeRecord) => void;
  onRecordInitials: (classIds: readonly string[], registryId: string) => void;
  onUndo: (classId: string, registryId: string) => void;
  /** Built once by the page (shared with the step's count); absent = built here from `rows`. */
  unjudged?: readonly JudgeSignOffGroup[];
  groups?: ReadonlyMap<string, JudgeSignOffGroup | null>;
  /** False when another registry's step already holds `#judge-days`. */
  anchored?: boolean;
}

/** Finished classes with no judge set, grouped as their sign-off is: initials are still owed. */
export function findUnjudgedGroups(
  showId: string,
  rows: readonly ResultsClassRow[]
): JudgeSignOffGroup[] {
  const groups = new Map<string, JudgeSignOffGroup>();
  for (const row of rows) {
    if (!row.takesJudgeSignOff || !row.runFinished || !isUnsetJudgeName(row.judgeName)) continue;
    const group = buildJudgeSignOffGroup(showId, rows, row.id);
    if (group) groups.set(group.key, group);
  }
  return [...groups.values()];
}

/** The sign-off group behind each judge-day record, by record key. */
export function buildRecordGroups(
  showId: string,
  rows: readonly ResultsClassRow[],
  records: readonly JudgeRecord[]
): Map<string, JudgeSignOffGroup | null> {
  return new Map(
    records.map(record => [
      record.key,
      buildJudgeSignOffGroup(showId, rows, record.review.classes[0]!.classId),
    ])
  );
}

/** A judge-day still owes initials: a class of it is finished and not yet initialled. */
export function judgeDayOwes(group: JudgeSignOffGroup | null | undefined): boolean {
  return group?.classes.some(item => item.runFinished && item.signedOffAt === null) ?? false;
}

/**
 * The judges' days on Results (MYK9-1924 phase 2a, one row per judge per day since MYK9-2693):
 * which days are finished and initialled, and one button per day that follows it, from printing
 * what is finished so far to recording the initials and the judge's record. It reads the very same
 * rows as the class list. Nothing blocks: a judge who is still judging can have what is finished
 * so far printed.
 */
export function ResultsJudgeProgress({
  showId,
  rows,
  records,
  printed,
  unjudged: givenUnjudged,
  groups: givenGroups,
  anchored = true,
  ...rowProps
}: ResultsJudgeProgressProps) {
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const { hash, key } = useLocation();
  // A finished class with no judge has no packet or record, but its sign-off is still owed.
  const unjudged = useMemo(
    () => givenUnjudged ?? findUnjudgedGroups(showId, rows),
    [givenUnjudged, rows, showId]
  );
  const hasRecords = records.length > 0 || unjudged.length > 0;
  useEffect(() => {
    if (anchored && hasRecords && hash === `#${JUDGE_DAYS_ANCHOR}`)
      ref.current?.scrollIntoView?.({ block: 'start' });
    // The location key changes on every navigation, so a second click on the same link scrolls too.
  }, [hash, key, hasRecords, anchored]);
  const days = useMemo(() => {
    const byDay = new Map<string, JudgeRecord[]>();
    for (const record of records) {
      const day = byDay.get(record.day);
      if (day) day.push(record);
      else byDay.set(record.day, [record]);
    }
    return [...byDay.values()];
  }, [records]);
  const groups = useMemo(
    () => givenGroups ?? buildRecordGroups(showId, rows, records),
    [givenGroups, records, rows, showId]
  );
  if (!hasRecords) return null;
  const { returnTo, pending, onRecordInitials, onUndo } = rowProps;
  const doneWord =
    (records[0]?.registryId ?? unjudged[0]?.registryId ?? 'AKC').trim().toUpperCase() === 'AKC'
      ? 'initialled'
      : 'signed';
  // A day with no judge set counts too: its initials are still owed.
  const total = records.length + unjudged.length;
  const initialled =
    records.filter(record => record.ready).length +
    unjudged.filter(group => group.classes.every(item => item.signedOffAt !== null)).length;
  return (
    <section
      id={anchored ? JUDGE_DAYS_ANCHOR : undefined}
      ref={ref}
      aria-labelledby={headingId}
      className="space-y-2 pb-2 pl-6"
    >
      <h3 id={headingId} className="text-xs font-semibold text-muted-foreground">
        {`${initialled} of ${total} judge ${total === 1 ? 'day' : 'days'} ${doneWord}`}
      </h3>
      {days.map(day => (
        <div key={day[0]!.day} className="space-y-1">
          <h4 className="text-xs font-medium uppercase text-muted-foreground">
            {day[0]!.dayLabel}
          </h4>
          <ul className="divide-y divide-border rounded-md border">
            {day.map(record => (
              <ResultsJudgeDayRow
                key={record.key}
                showId={showId}
                record={record}
                group={groups.get(record.key) ?? null}
                printed={printed.has(record.key)}
                doneWord={doneWord}
                {...rowProps}
              />
            ))}
          </ul>
        </div>
      ))}
      {unjudged.length > 0 && (
        <ul className="divide-y divide-border rounded-md border">
          {unjudged.map(group => (
            <ResultsUnjudgedDayRow
              key={group.key}
              showId={showId}
              group={group}
              returnTo={returnTo}
              pending={pending}
              onRecordInitials={onRecordInitials}
              onUndo={onUndo}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
