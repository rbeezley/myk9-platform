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
import { compareLevelsByProgression } from '@/features/premium/pdf/bodies/classOrder';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
import type { ClassInfo } from '../classInfo';
import { akcRegistry, scheduleNames, type RegistryOf, type ScheduleNames } from './scheduleNames';
import { classSearchText, dayLabel } from './scheduleText';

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

/** Level by the trial's own ladder (UKC puts Superior before Master), then section. */
function compareSteps(a: ClassInfo, b: ClassInfo, registryOf: RegistryOf): number {
  return (
    compareLevelsByProgression(a.level, b.level, registryOf(a.trialId)) ||
    a.section.localeCompare(b.section)
  );
}

export function compareScheduleClasses(
  a: ClassInfo,
  b: ClassInfo,
  registryOf: RegistryOf = akcRegistry
): number {
  return (
    compareClockTimes(a.time, b.time) ||
    (a.classOrder ?? Number.MAX_SAFE_INTEGER) - (b.classOrder ?? Number.MAX_SAFE_INTEGER) ||
    a.element.localeCompare(b.element) ||
    compareSteps(a, b, registryOf)
  );
}

function buildElements(classes: readonly ClassInfo[], registryOf: RegistryOf): ScheduleElement[] {
  return [...groupBy(classes, c => c.element)]
    .map(([element, list]) => {
      const sorted = [...list].sort((a, b) => compareSteps(a, b, registryOf));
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
  judgeSource: readonly ClassInfo[] = classes,
  registryOf: RegistryOf = akcRegistry
): ScheduleDay[] {
  const byId = new Map(judgeSource.map(c => [c.id, c]));
  const names = scheduleNames(judgeSource, registryOf);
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
          elements: buildElements(trialClasses, registryOf),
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

/** Every word typed must be found somewhere in what the class's row and headings say. */
export function searchClasses(
  classes: readonly ClassInfo[],
  query: string,
  names: ScheduleNames = scheduleNames(classes),
  dogNamesByClassId: ReadonlyMap<string, readonly string[]> = new Map()
): ClassInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...classes];
  return classes.filter(cls => {
    const text = classSearchText(cls, names, dogNamesByClassId.get(cls.id) ?? []);
    return words.every(word => text.includes(word));
  });
}
