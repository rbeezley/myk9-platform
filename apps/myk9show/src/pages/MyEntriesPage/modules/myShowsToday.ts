/**
 * The My Shows Today panel's model (MYK9-2988, MYK9-3294 phase 4): every class the exhibitor's
 * dogs still have to run today, across every show running today, with the next run first.
 *
 * Built from the page's own show groups, the same ones the list below renders, so a dog's name,
 * class and time agree with its row and a cold offline replica cannot blank them. Only posted
 * facts are carried: a class with no posted start time goes to its own group and is never given
 * a guessed place in the day, and a ring, armband or running order is shown only once posted.
 *
 * @module MyEntriesPage/modules/myShowsToday
 */

import { parseStoredClockTime } from '@myk9/core/clock-time';
import { isShowPastInTrialZones, trialDayState } from './dayCheckIn';
import type { MyShowClass, MyShowGroup } from './groupEntriesByShow';
import { isExpectedClass, isOutstandingClass } from './myShowLifecycle';
import { isExhibitorInEntry } from './statusFilterPredicate';

/** One class a dog still has to run today. */
export interface TodayRun {
  /** The entry row id: unique across the page. */
  key: string;
  showId: string;
  showName: string;
  dogName: string;
  /** Undefined until the secretary assigns one. */
  armband: string | undefined;
  className: string;
  /** For the judge lookup; undefined on a row whose class has not replicated. */
  classId: string | undefined;
  /** As stored; undefined when the class has no posted time. */
  startTime: string | undefined;
  /** As stored; undefined until posted. */
  ring: string | undefined;
  /** The secretary's published running order; undefined until posted. */
  runOrder: number | undefined;
}

/** One show running today, with the dogs that have finished there. */
export interface TodayShow {
  showId: string;
  showName: string;
  /** "Topeka, KS", or undefined when the show carries no city. */
  place: string | undefined;
  /** Dogs entered today whose classes are all done. */
  finishedDogNames: string[];
}

export interface TodayPanelModel {
  /** Shows running today for the exhibitor, the next run's show first. Empty: no panel. */
  shows: TodayShow[];
  /** The soonest timed run, or null when no run left today has a posted time. */
  next: TodayRun | null;
  /** The other timed runs, soonest first. */
  later: TodayRun[];
  /** Runs with no posted start time, in show then dog order. */
  untimed: TodayRun[];
  /** Today's date as the trial calendar reads it ("Sat, Jan 16"), when known. */
  dayLabel: string | undefined;
}

const EMPTY: TodayPanelModel = {
  shows: [],
  next: null,
  later: [],
  untimed: [],
  dayLabel: undefined,
};

function minutes(time: string | undefined): number | null {
  return time ? parseStoredClockTime(time) : null;
}

/**
 * "Sat, Jan 16" for a trial's calendar day. The trial date is a local-midnight Date for a
 * calendar day, so midday UTC on that day reads back as the same day in every show zone.
 */
function trialDayLabel(cls: MyShowClass): string | undefined {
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

function placeOf(group: MyShowGroup): string | undefined {
  const city = group.location?.city?.trim();
  const state = group.location?.state?.trim();
  if (!city) return undefined;
  return state ? `${city}, ${state}` : city;
}

/** Classes the show still expects this dog in today: confirmed, not withdrawn, moved or pulled. */
function todaysClasses(classes: readonly MyShowClass[], now: Date): MyShowClass[] {
  return classes.filter(
    cls =>
      cls.status === 'entered' &&
      cls.entryStatus !== undefined &&
      isExhibitorInEntry({ entryStatus: cls.entryStatus }) &&
      isExpectedClass(cls) &&
      trialDayState(cls.trialDate, cls.trialTimezone, now) === 'today'
  );
}

export function buildTodayPanel(groups: readonly MyShowGroup[], now: Date): TodayPanelModel {
  const shows: TodayShow[] = [];
  const timed: Array<{
    run: TodayRun;
    minutes: number;
    zone: string | undefined;
    showIndex: number;
  }> = [];
  const untimed: TodayRun[] = [];
  let dayLabel: string | undefined;
  for (const group of groups) {
    // Not past, then the per-class trial-zone day decides. No device-calendar start-date filter:
    // an exhibitor west of the venue just after venue midnight must still see the first day.
    if (isShowPastInTrialZones(group, now)) continue;
    if (!group.showId || group.isShowUnreadable || group.isShowCancelled) continue;
    const show: TodayShow = {
      showId: group.showId,
      showName: group.showName,
      place: placeOf(group),
      finishedDogNames: [],
    };
    const showIndex = shows.length;
    let entered = false;
    for (const dog of group.dogs) {
      const todays = todaysClasses(dog.classes, now);
      if (todays.length === 0) continue;
      entered = true;
      dayLabel ??= trialDayLabel(todays[0]!);
      const outstanding = todays.filter(isOutstandingClass);
      if (outstanding.length === 0) {
        show.finishedDogNames.push(dog.dogName);
        continue;
      }
      for (const cls of outstanding) {
        const run: TodayRun = {
          key: cls.id,
          showId: group.showId,
          showName: group.showName,
          dogName: dog.dogName,
          armband: dog.armband,
          className: cls.name,
          classId: cls.classId,
          startTime: cls.startTime,
          ring: cls.ring,
          runOrder: cls.runOrder != null && cls.runOrder > 0 ? cls.runOrder : undefined,
        };
        const at = minutes(cls.startTime);
        if (at === null) untimed.push(run);
        else timed.push({ run, minutes: at, zone: cls.trialTimezone, showIndex });
      }
    }
    if (entered) shows.push(show);
  }
  if (shows.length === 0) return EMPTY;

  // Posted times are wall-clock times in each trial's own zone. They interleave only when every
  // timed run shares one zone; otherwise each show keeps its own block rather than being put in
  // an order the clocks do not support.
  const oneZone = new Set(timed.map(run => run.zone)).size <= 1;
  timed.sort((a, b) =>
    oneZone || a.showIndex === b.showIndex
      ? a.minutes - b.minutes || a.showIndex - b.showIndex
      : a.showIndex - b.showIndex
  );
  const runs = timed.map(item => item.run);
  const next = runs[0] ?? null;
  // The next run's show leads, so its Ringside link is the first one.
  const ordered = next
    ? [
        ...shows.filter(s => s.showId === next.showId),
        ...shows.filter(s => s.showId !== next.showId),
      ]
    : shows;
  return { shows: ordered, next, later: runs.slice(1), untimed, dayLabel };
}

const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five'];

/** "Bear", "Bear and Juni", "Bear, Juni and Willow". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * "Two shows today: A in Topeka, KS and B in Lawrence, KS." The app knows each show's town,
 * not the drive between them, so it names the places and states no travel time.
 */
export function travelNote(shows: readonly TodayShow[]): string {
  const count = COUNT_WORDS[shows.length] ?? String(shows.length);
  const named = shows.map(show =>
    show.place ? `${show.showName} in ${show.place}` : show.showName
  );
  return `${count} shows today: ${joinNames(named)}. Check each show's class times before you travel between them.`;
}
