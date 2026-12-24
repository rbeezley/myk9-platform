/**
 * "Later this show" on the Today panel (MYK9-3433, Version D): one line for each later day of a
 * show running today, counted from the exhibitor's own classes. "Sun, Dec 27 · 4 classes from
 * 8:30 AM". The time is the earliest posted start of that day's classes, and is left out when
 * none is posted: the app never guesses a time.
 *
 * @module MyEntriesPage/modules/laterThisShow
 */

import { parseStoredClockTime } from '@myk9/core/clock-time';
import { formatClassTime } from '@/features/show-today/showTodayBanner.helpers';
import { isTrialDayAhead } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import { isExpectedClass } from './myShowLifecycle';
import { calendarDayOf } from './showPastInZones';
import { isExhibitorInEntry } from './statusFilterPredicate';

export interface LaterShowDay {
  /** "Sun, Dec 27". */
  dayLabel: string;
  /** The exhibitor's classes that day, across their dogs. */
  classCount: number;
  /** "8:30 AM", the earliest posted start that day; undefined when none is posted. */
  firstStart: string | undefined;
}

/** "Sat, Dec 26" for a trial date, which is a local-midnight Date standing for a calendar day. */
export function trialDayLabel(cls: MyShowClass): string | undefined {
  const date = cls.trialDate;
  if (!date || Number.isNaN(date.getTime())) return undefined;
  const midday = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(midday);
}

/** A class the show still expects this exhibitor in, on a day still ahead in the trial's zone. */
function isLaterClass(cls: MyShowClass, now: Date): boolean {
  return (
    cls.status === 'entered' &&
    cls.entryStatus !== undefined &&
    isExhibitorInEntry({ entryStatus: cls.entryStatus }) &&
    isExpectedClass(cls) &&
    isTrialDayAhead(cls.trialDate, cls.trialTimezone, now)
  );
}

/** The show's later days for this exhibitor, soonest first. */
export function laterThisShow(group: MyShowGroup, now: Date): LaterShowDay[] {
  const byDay = new Map<string, MyShowClass[]>();
  for (const dog of group.dogs) {
    for (const cls of dog.classes) {
      if (!isLaterClass(cls, now)) continue;
      const day = calendarDayOf(cls.trialDate!);
      byDay.set(day, [...(byDay.get(day) ?? []), cls]);
    }
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, classes]) => {
      const dayLabel = trialDayLabel(classes[0]!);
      if (!dayLabel) return [];
      let first: { at: number; raw: string } | undefined;
      for (const cls of classes) {
        const at = cls.startTime ? parseStoredClockTime(cls.startTime) : null;
        if (at !== null && cls.startTime && (!first || at < first.at)) {
          first = { at, raw: cls.startTime };
        }
      }
      return [
        {
          dayLabel,
          classCount: classes.length,
          firstStart: first ? formatClassTime(first.raw) : undefined,
        },
      ];
    });
}

/** "Sun, Dec 27 · 4 classes from 8:30 AM", or without the time when none is posted. */
export function laterDayLine(day: LaterShowDay): string {
  const count = `${day.classCount} ${day.classCount === 1 ? 'class' : 'classes'}`;
  return `${day.dayLabel} · ${day.firstStart ? `${count} from ${day.firstStart}` : count}`;
}
