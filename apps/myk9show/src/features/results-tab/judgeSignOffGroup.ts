/**
 * The judge's day around one class, for the Results tab's Judge sign-off section (MYK9-1031).
 *
 * The judge initials (AKC) or signs (UKC, ASCA) the marked catalog once, at the END of their day,
 * for every class they judged that day (MYK9-1030). The day and whether it is over are NOT derived
 * here: every row carries the Overview's own `judgeDayKey` and `runFinished` (judgeDayStatus.ts),
 * so a class holding only entries waiting on acceptance keeps the day open here exactly as it does
 * on Overview. Cancelled classes and classes KNOWN to have nothing to run have nothing to sign and
 * are not listed, but every class of the day (listed or not) must be finished before the day is.
 *
 * Pure, so the grouping and the record/undo gates are tested on the real row shape.
 */
import {
  getCockpitJudgeDayCatalogHref,
  getCockpitReportHref,
} from '@/features/show-map/cockpit/cockpitRoutes';
import { formatJudgeDayDate, trialCalendarDate } from '@/features/show-map/judgeDay';
import type { ReportScope } from '@/lib/reports/types';
import type { ResultsClassRow } from './buildResultsClassRows';

export interface JudgeSignOffGroupClass {
  id: string;
  name: string;
  trialLabel: string;
  runFinished: boolean;
  /** Fully scored but not marked Completed: the sign-off cannot be recorded until it is. */
  needsCompletion: boolean;
  signedOffAt: string | null;
  /** Complete, status Completed, not yet signed: what one "Initialed" press records. */
  recordable: boolean;
}

export interface JudgeSignOffGroup {
  key: string;
  judgeName: string;
  /** "Sat, Oct 10", or an empty string when the trial has no date. */
  dayLabel: string;
  /** `YYYY-MM-DD`, or an empty string when the trial has no date. Orders and groups the days. */
  day: string;
  registryId: string;
  classes: readonly JudgeSignOffGroupClass[];
  finishedCount: number;
  signedCount: number;
  /** Every class of the day has finished, so the judge can initial the whole day. */
  dayComplete: boolean;
  /** The classes one record writes. Empty until the day is complete. */
  recordClassIds: readonly string[];
  /**
   * MYK9-1036: the judge (the Show Map's id) and date the marked catalog prints. Absent when the
   * class has no judge id or no date, where `catalogScope` is all there is to print.
   */
  catalogJudgeDay?: { judgeId: string; date: string };
  /** The narrowest existing Result Catalog scope that covers the whole day (no-judge fallback). */
  catalogScope: ReportScope;
}

function catalogScopeFor(showId: string, group: readonly ResultsClassRow[]): ReportScope {
  const first = group[0]!;
  if (group.length === 1) {
    return { kind: 'class', showId, trialId: first.trialId, classId: first.id };
  }
  const trialIds = new Set(group.map(row => row.trialId));
  return trialIds.size === 1
    ? { kind: 'trial', showId, trialId: first.trialId }
    : { kind: 'show', showId };
}

/** The group the selected class belongs to, or null when nothing in its day needs a sign-off. */
export function buildJudgeSignOffGroup(
  showId: string,
  rows: readonly ResultsClassRow[],
  classId: string
): JudgeSignOffGroup | null {
  const selected = rows.find(row => row.id === classId);
  if (!selected) return null;
  const dayRows = rows.filter(row => row.judgeDayKey === selected.judgeDayKey);
  const members = dayRows.filter(row => row.takesJudgeSignOff);
  if (members.length === 0) return null;

  const classes = members.map((row): JudgeSignOffGroupClass => ({
    id: row.id,
    name: row.name,
    trialLabel: row.trialLabel,
    runFinished: row.runFinished,
    needsCompletion: row.signOffNeedsCompletion && row.judgeSignedOffAt === null,
    signedOffAt: row.judgeSignedOffAt,
    recordable: row.signOffRecordable && row.judgeSignedOffAt === null,
  }));
  const dayComplete = dayRows.every(row => row.runFinished);
  const catalogDate = trialCalendarDate(selected.trialDate);
  return {
    key: selected.judgeDayKey,
    judgeName: selected.judgeName,
    dayLabel: formatJudgeDayDate(selected.trialDate),
    day: catalogDate ?? '',
    registryId: members[0]!.registryId,
    classes,
    finishedCount: classes.filter(item => item.runFinished).length,
    signedCount: classes.filter(item => item.signedOffAt !== null).length,
    dayComplete,
    recordClassIds: dayComplete ? classes.filter(item => item.recordable).map(item => item.id) : [],
    ...(selected.judgeId && catalogDate
      ? { catalogJudgeDay: { judgeId: selected.judgeId, date: catalogDate } }
      : {}),
    catalogScope: catalogScopeFor(showId, members),
  };
}

/** MYK9-1036: the catalog for this judge's day alone, not the trial or show that contains it. */
export function markedCatalogHref(showId: string, group: JudgeSignOffGroup, returnTo: string) {
  return group.catalogJudgeDay
    ? getCockpitJudgeDayCatalogHref({ showId, ...group.catalogJudgeDay, returnTo })
    : getCockpitReportHref({ reportId: 'result-catalog', scope: group.catalogScope, returnTo });
}
