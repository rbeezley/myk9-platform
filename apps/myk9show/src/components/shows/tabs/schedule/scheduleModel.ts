/**
 * MYK9-3463: the exhibitor schedule as the page reads it: day, then trial, then element, with the
 * search over the whole show. Pure, so the list, the search and the export cannot disagree.
 */
import { compareClockTimes } from '@myk9/core';
import {
  placeJudges,
  type ClassJudge,
  type JudgePlacement,
} from '@/features/_shared/judgePlacement';
import { formatEntryDate } from '@/lib/format/dates';
import {
  isUnsetJudgeName,
  judgeNameOrUnsetLabel,
  UNSET_JUDGE_LABEL,
  UNSET_JUDGE_STORED_TEXT,
} from '@/utils/classJudgeDisplay';
import { formatRingLabel } from '@/utils/ringLabel';
import { compareLevels } from '@/utils/schedule-summary';
import { classTrialLabel, type ClassInfo } from '../classInfo';
import { scheduleNames, type ScheduleNames } from './scheduleNames';
import { scheduleStatusText } from './scheduleStatus';

export interface ScheduleElement {
  element: string;
  classes: ClassInfo[];
  /** The one ring every class here has, or null when they differ or none is posted. */
  ring: string | null;
  firstTime: string;
}

export interface ScheduleTrial {
  id: string;
  label: string;
  elements: ScheduleElement[];
  judges: JudgePlacement;
}

export interface ScheduleDay {
  /** `YYYY-MM-DD`, or '' for classes whose trial has no date. */
  date: string;
  label: string;
  classCount: number;
  trials: ScheduleTrial[];
}

export function dayLabel(date: string): string {
  // "Sat, Dec 26": the year is on the page header already.
  return date ? formatEntryDate(date).replace(/, \d{4}$/, '') : 'Date to be announced';
}

export function judgeOfClass(cls: ClassInfo | undefined): ClassJudge | null {
  if (!cls || isUnsetJudgeName(cls.judgeName)) return null;
  return { key: cls.judgeId || cls.judgeName, name: cls.judgeName };
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function compareScheduleClasses(a: ClassInfo, b: ClassInfo): number {
  return (
    compareClockTimes(a.time, b.time) ||
    (a.classOrder ?? Number.MAX_SAFE_INTEGER) - (b.classOrder ?? Number.MAX_SAFE_INTEGER) ||
    a.element.localeCompare(b.element) ||
    compareLevels(a.level, b.level) ||
    a.section.localeCompare(b.section)
  );
}

function buildElements(classes: readonly ClassInfo[]): ScheduleElement[] {
  return [...groupBy(classes, c => c.element)]
    .map(([element, list]) => {
      const sorted = [...list].sort(
        (a, b) => compareLevels(a.level, b.level) || a.section.localeCompare(b.section)
      );
      const rings = new Set(sorted.map(c => c.ring ?? ''));
      const firstTime = [...sorted].sort((a, b) => compareClockTimes(a.time, b.time))[0]!.time;
      return {
        element,
        classes: sorted,
        ring: rings.size === 1 ? sorted[0]!.ring || null : null,
        firstTime,
      };
    })
    .sort(
      (a, b) => compareClockTimes(a.firstTime, b.firstTime) || a.element.localeCompare(b.element)
    );
}

/**
 * `judgeSource` is the whole show's classes: a judge heading says "all classes", so it is placed
 * from every class of the trial even when "Mine only" is showing a few of them.
 */
export function buildSchedule(
  classes: readonly ClassInfo[],
  judgeSource: readonly ClassInfo[] = classes
): ScheduleDay[] {
  const byId = new Map(judgeSource.map(c => [c.id, c]));
  const names = scheduleNames(judgeSource);
  const allByTrial = groupBy(judgeSource, c => c.trialId);

  return [...groupBy(classes, c => (c.trialDate ?? '').slice(0, 10))]
    .sort(([a], [b]) => (a || '9999').localeCompare(b || '9999'))
    .map(([date, dayClasses]) => ({
      date,
      label: dayLabel(date),
      classCount: dayClasses.length,
      trials: [...groupBy(dayClasses, c => c.trialId)]
        .map(([id, trialClasses]) => ({
          id,
          label: names.trial(trialClasses[0]!),
          number: trialClasses[0]!.trialNumber ?? '',
          elements: buildElements(trialClasses),
          judges: placeJudges(
            [...groupBy(allByTrial.get(id) ?? trialClasses, c => c.element)].map(
              ([element, list]) => ({ element, classIds: list.map(c => c.id) })
            ),
            classId => judgeOfClass(byId.get(classId))
          ),
        }))
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })),
    }));
}

/** The day to open on: today if the show runs today, else the next one, else the last. */
export function defaultDayIndex(days: readonly ScheduleDay[], today: string): number {
  const index = days.findIndex(d => d.date >= today);
  return index >= 0 ? index : Math.max(days.length - 1, 0);
}

/**
 * Every word typed must be found somewhere in what the row and its headings say: element, level,
 * class name, trial, time, status, entries, ring and judge (or that none is announced).
 */
export function searchClasses(
  classes: readonly ClassInfo[],
  query: string,
  names: ScheduleNames = scheduleNames(classes)
): ClassInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...classes];
  return classes.filter(cls => {
    const judge =
      judgeOfClass(cls)?.name ??
      `${judgeNameOrUnsetLabel(cls.judgeName, { compact: true })} ${UNSET_JUDGE_LABEL} ${UNSET_JUDGE_STORED_TEXT}`;
    const text = [
      cls.element,
      names.level(cls),
      cls.section,
      cls.className,
      cls.name,
      names.trial(cls),
      classTrialLabel(cls),
      cls.time,
      scheduleStatusText(cls),
      cls.entryCount == null ? 'entries unavailable' : `${cls.entryCount} entries`,
      cls.userHasEntry ? 'my entry' : '',
      formatRingLabel(cls.ring),
      judge,
    ]
      .join(' ')
      .toLowerCase();
    return words.every(word => text.includes(word));
  });
}
