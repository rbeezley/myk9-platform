/**
 * The My Shows show-day card's rows (MYK9-2988): for every show with a class today, one line per
 * dog naming its NEXT class today and that class's start time.
 *
 * Built from the page's own show groups, the same ones the list below renders, so a dog's name,
 * class and time agree with its row and a cold offline replica cannot blank them. Dogs sort by
 * soonest next class so an imminent run is never the one hidden behind "+N more"; a dog with no
 * posted time sorts after timed ones, and a dog finished for the day sorts last.
 *
 * @module MyEntriesPage/modules/myShowsToday
 */

import { parseStoredClockTime } from '@myk9/core/clock-time';
import type { ShowTodayCardItem, ShowTodayDogLine } from '@/features/show-today/ShowTodayCard';
import { isShowPastInTrialZones, trialDayState } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import { isExpectedClass, isOutstandingClass } from './myShowLifecycle';
import { isExhibitorInEntry } from './statusFilterPredicate';

function minutes(time: string | undefined): number | null {
  return time ? parseStoredClockTime(time) : null;
}

function compareTimes(a: number | null, b: number | null): number {
  if (a !== null && b !== null) return a - b;
  if (a !== null) return -1;
  if (b !== null) return 1;
  return 0;
}

export function buildShowTodayCardItems(
  groups: readonly MyShowGroup[],
  now: Date
): ShowTodayCardItem[] {
  const items: ShowTodayCardItem[] = [];
  for (const group of groups) {
    // Not past, then the per-class trial-zone day decides. No device-calendar start-date filter:
    // an exhibitor west of the venue just after venue midnight must still see the first day.
    if (isShowPastInTrialZones(group, now)) continue;
    if (!group.showId || group.isShowUnreadable || group.isShowCancelled) continue;
    const dogs: Array<ShowTodayDogLine & { sort: number | null }> = [];
    for (const dog of group.dogs) {
      // Classes the show still expects this dog in today: a confirmed entry (not pending, not
      // withdrawn or moved), not pulled at the gate. A dog with none is not shown at all.
      const todays: MyShowClass[] = dog.classes.filter(
        cls =>
          cls.status === 'entered' &&
          cls.entryStatus !== undefined &&
          isExhibitorInEntry({ entryStatus: cls.entryStatus }) &&
          isExpectedClass(cls) &&
          trialDayState(cls.trialDate, cls.trialTimezone, now) === 'today'
      );
      if (todays.length === 0) continue;
      const upcoming = todays
        .filter(isOutstandingClass)
        .sort((a, b) => compareTimes(minutes(a.startTime), minutes(b.startTime)));
      const next = upcoming[0];
      dogs.push({
        key: dog.id,
        dogName: dog.dogName,
        nextClassName: next?.name ?? null,
        nextClassTime: next?.startTime ?? null,
        nextClassRing: next?.ring ?? null,
        allDone: !next,
        sort: minutes(next?.startTime),
      });
    }
    if (dogs.length === 0) continue;
    dogs.sort((a, b) =>
      a.allDone !== b.allDone ? (a.allDone ? 1 : -1) : compareTimes(a.sort, b.sort)
    );
    items.push({
      showId: group.showId,
      showName: group.showName,
      dogs: dogs.map(dog => ({
        key: dog.key,
        dogName: dog.dogName,
        nextClassName: dog.nextClassName,
        nextClassTime: dog.nextClassTime,
        nextClassRing: dog.nextClassRing,
        allDone: dog.allDone,
      })),
    });
  }
  return items;
}
