import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import type { ResultsClassRow } from './buildResultsClassRows';
import { buildJudgeSignOffGroup, type JudgeSignOffGroup } from './judgeSignOffGroup';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import { JudgeRecordDeliveryNote } from './JudgeRecordDeliveryNote';

import { ResultsJudgeDayRow } from './ResultsJudgeDayRow';
import { ResultsUnjudgedDayRow } from './ResultsUnjudgedDayRow';
import { JUDGE_DAYS_ANCHOR, judgeDayAnchorId, judgeDayKeyFromHash } from './resultsTabRoutes';
import { hasAnyScore, tallyJudgeDays } from './judgeDayTally';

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
  // A link to one judge's day (Needs Attention) names it in the hash; that day opens and scrolls.
  const linkedDayKey = judgeDayKeyFromHash(hash);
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
  const rowsById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);
  // Which days are open: the secretary's own choice wins; otherwise a day that ever opened by
  // itself stays open, so recording the last initials of a day never snaps it shut (MYK9-3249).
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
  const [everOpen, setEverOpen] = useState<ReadonlySet<string>>(() => new Set());
  const linkedRecord = linkedDayKey
    ? records.find(record => groups.get(record.key)?.key === linkedDayKey)
    : undefined;
  // A judge assigned by id whose name is not on this device has no record: its classes sit in an
  // unjudged group under the same day key, and the link lands there instead.
  const linkedUnjudged =
    linkedDayKey && !linkedRecord ? unjudged.find(group => group.key === linkedDayKey) : undefined;
  const linkedTarget = linkedRecord ?? linkedUnjudged;
  const linkedDay = linkedTarget ? linkedTarget.day || 'no-date' : null;
  // A link to one judge's day opens that day (React's adjust-state-while-rendering pattern).
  const linkToken = linkedDay ? `${key}:${linkedDay}` : null;
  const [seenLink, setSeenLink] = useState<string | null>(null);
  if (linkToken !== seenLink) {
    setSeenLink(linkToken);
    if (linkedDay) setChosen(current => ({ ...current, [linkedDay]: true }));
  }
  // Once per navigation: the records are rebuilt by every score or initials, which must not drag
  // the page back to the linked row. The effect depends on the navigation and whether the target
  // exists yet, never on the record object itself.
  const linkedFound = linkedTarget !== undefined;
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedFound || !linkedDayKey) return;
    const navigation = `${key}:${linkedDayKey}`;
    if (scrolledFor.current === navigation) return;
    scrolledFor.current = navigation;
    document.getElementById(judgeDayAnchorId(linkedDayKey))?.scrollIntoView?.({ block: 'start' });
  }, [linkedFound, linkedDayKey, key]);
  const dayKeys = days.map(day => day.day || 'no-date');
  const dayTallies = days.map(day => tallyJudgeDays(day.records, day.unjudged));
  const dayHasScores = days.map(
    day =>
      day.records.some(record => hasAnyScore(record, rowsById)) ||
      day.unjudged.some(group =>
        group.classes.some(item => (rowsById.get(item.id)?.scoredCount ?? 0) > 0)
      )
  );
  const tally = tallyJudgeDays(records, unjudged);
  // A day with work or scores opens by itself. A finished day and one not started stay compact.
  const openByDefault = (index: number) => {
    const { due, done, total } = dayTallies[index]!;
    return due > 0 || (done < total && dayHasScores[index]!);
  };
  const defaultOpenKeys = dayKeys.filter((_, index) => openByDefault(index)).join('|');
  // Remember each day that opened by itself (React's adjust-state-while-rendering pattern).
  const [seenDefaults, setSeenDefaults] = useState('');
  if (defaultOpenKeys !== seenDefaults) {
    setSeenDefaults(defaultOpenKeys);
    const missing = defaultOpenKeys.split('|').filter(key => key && !everOpen.has(key));
    if (missing.length > 0) setEverOpen(new Set([...everOpen, ...missing]));
  }
  const isOpen = (index: number) =>
    chosen[dayKeys[index]!] ?? (openByDefault(index) || everOpen.has(dayKeys[index]!));
  if (!hasRecords) return null;
  const { returnTo, pending, onRecordInitials, onUndo } = rowProps;
  const doneWord =
    (records[0]?.registryId ?? unjudged[0]?.registryId ?? 'AKC').trim().toUpperCase() === 'AKC'
      ? 'initialled'
      : 'signed';
  return (
    <section id={JUDGE_DAYS_ANCHOR} ref={ref} aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3
          id={headingId}
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {doneWord === 'initialled' ? 'Judge initials' : 'Judge signatures'}
        </h3>
        <span className="text-sm text-muted-foreground">
          {`${tally.done} of ${tally.total} recorded`}
        </span>
      </div>
      {days.map((day, index) => {
        const dayTally = dayTallies[index]!;
        const allDone = dayTally.done === dayTally.total;
        const open = isOpen(index);
        return (
          <div key={day.day || 'no-date'} className="rounded-lg border bg-card">
            <details
              data-judge-day-group={day.day || 'no-date'}
              open={open}
              onToggle={event => {
                const next = event.currentTarget.open;
                const key = dayKeys[index]!;
                if (next !== isOpen(index)) setChosen(current => ({ ...current, [key]: next }));
              }}
              className="group"
            >
              <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  className="h-4 w-4 flex-none text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
                <h4 className="font-semibold">{day.label}</h4>
                <span className="ml-auto text-muted-foreground">
                  {allDone ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                      Complete
                    </span>
                  ) : dayTally.due > 0 ? (
                    <span className="font-medium text-foreground">{`${dayTally.due} ready`}</span>
                  ) : dayHasScores[index] ? (
                    'Judging'
                  ) : (
                    'Not started'
                  )}
                </span>
              </summary>
              <ul className="divide-y divide-border border-t">
                {day.records.map(record => (
                  <ResultsJudgeDayRow
                    key={record.key}
                    showId={showId}
                    record={record}
                    group={groups.get(record.key) ?? null}
                    printed={printed.has(record.key)}
                    dayOpen={open}
                    doneWord={doneWord}
                    hasResults={hasAnyScore(record, rowsById)}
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
            </details>
            {/* A record email that did not arrive is never folded away with its day. */}
            {!open && (
              <div className="space-y-1 px-3 pb-1 text-sm empty:hidden">
                {day.records.map(
                  record =>
                    record.ready &&
                    record.judgeId && (
                      <JudgeRecordDeliveryNote
                        key={record.key}
                        showId={showId}
                        judgeId={record.judgeId}
                        day={record.day}
                      />
                    )
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
