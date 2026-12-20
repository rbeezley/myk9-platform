import { useEffect, useId, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';

import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import type { ResultsClassRow } from './buildResultsClassRows';
import { buildJudgeSignOffGroup, type JudgeSignOffGroup } from './judgeSignOffGroup';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import { ResultsJudgeDayRow } from './ResultsJudgeDayRow';
import { ResultsUnjudgedDayRow } from './ResultsUnjudgedDayRow';
import { JUDGE_DAYS_ANCHOR } from './resultsTabRoutes';

interface DaySection {
  day: string;
  label: string;
  records: JudgeRecord[];
  unjudged: JudgeSignOffGroup[];
}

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
  /** Built once by the page (shared with the Finish list); absent = built here from `rows`. */
  unjudged?: readonly JudgeSignOffGroup[];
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
    if (hasRecords && hash === `#${JUDGE_DAYS_ANCHOR}`)
      ref.current?.scrollIntoView?.({ block: 'start' });
    // The location key changes on every navigation, so a second click on the same link scrolls too.
  }, [hash, key, hasRecords]);
  // One section per calendar day, in date order. A class with no judge sits under its own day, so
  // it never reads as part of the last dated day; classes with no date at all come last, headed
  // "Date not set" (MYK9-3249).
  const days = useMemo(() => {
    const byDay = new Map<string, DaySection>();
    const section = (day: string, label: string) => {
      let found = byDay.get(day);
      if (!found) {
        found = { day, label: day ? label : 'Date not set', records: [], unjudged: [] };
        byDay.set(day, found);
      }
      return found;
    };
    for (const record of records) section(record.day, record.dayLabel).records.push(record);
    for (const group of unjudged) section(group.day, group.dayLabel).unjudged.push(group);
    return [...byDay.values()].sort((a, b) =>
      a.day === b.day ? 0 : !a.day ? 1 : !b.day ? -1 : a.day < b.day ? -1 : 1
    );
  }, [records, unjudged]);
  const groups = useMemo(
    () =>
      new Map(
        records.map(record => [
          record.key,
          buildJudgeSignOffGroup(showId, rows, record.review.classes[0]!.classId),
        ])
      ),
    [records, rows, showId]
  );
  if (!hasRecords) return null;
  const { returnTo, pending, onRecordInitials, onUndo } = rowProps;
  const doneWord =
    (records[0]?.registryId ?? unjudged[0]?.registryId ?? 'AKC').trim().toUpperCase() === 'AKC'
      ? 'initialled'
      : 'signed';
  // A day with no judge set counts too: its initials are still owed.
  const total = records.length + unjudged.length;
  const signedUnjudged = (group: JudgeSignOffGroup) =>
    group.classes.every(item => item.signedOffAt !== null);
  const initialled =
    records.filter(record => record.ready).length + unjudged.filter(signedUnjudged).length;
  // Due now: the day is over and the initials are owed. The rest are still being judged.
  const dueNow =
    records.filter(record => !record.ready && record.review.done).length +
    unjudged.filter(group => !signedUnjudged(group) && group.dayComplete).length;
  const inProgress = total - initialled - dueNow;
  const detail = [
    dueNow > 0 ? `${dueNow} due now` : null,
    inProgress > 0 ? `${inProgress} still in progress` : null,
  ].filter(Boolean);
  return (
    <section
      id={JUDGE_DAYS_ANCHOR}
      ref={ref}
      aria-labelledby={headingId}
      className="space-y-2 pb-2 pl-6"
    >
      <h3 id={headingId} className="text-xs font-semibold text-muted-foreground">
        {`${initialled} of ${total} judge ${total === 1 ? 'day' : 'days'} ${doneWord}`}
      </h3>
      {detail.length > 0 && <p className="text-xs text-muted-foreground">{detail.join(' · ')}</p>}
      {days.map(day => (
        <div key={day.day || 'no-date'} className="space-y-1">
          <h4 className="text-xs font-medium uppercase text-muted-foreground">{day.label}</h4>
          <ul className="divide-y divide-border rounded-md border">
            {day.records.map(record => (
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
            {day.unjudged.map(group => (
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
        </div>
      ))}
    </section>
  );
}
