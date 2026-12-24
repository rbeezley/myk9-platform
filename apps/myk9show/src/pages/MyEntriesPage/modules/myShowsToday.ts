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
import { formatTrialIdentity } from '@/components/entries/management/checkInDesk/peopleRoster';
import { zonedTimeToUtcDate } from '@/features/lifecycle-emails/schedule';
import { formatClassTime } from '@/features/show-today/showTodayBanner.helpers';
import { buildVenueMapsUrls, formatVenueAddress } from '@/utils/venueMaps';
import { buildDayCheckInContext, isShowPastInTrialZones, trialDayState } from './dayCheckIn';
import type { MyShowClass, MyShowDog, MyShowGroup } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { isExpectedClass, isOutstandingClass } from './myShowLifecycle';
import { deriveClassRowState, type ClassRowKind } from './myShowDogState';
import { isExhibitorInEntry } from './statusFilterPredicate';
import { laterThisShow, trialDayLabel, type LaterShowDay } from './laterThisShow';
import { todayCheckIn } from './todayCheckIn';

/** The calls that send a person to the ring now. Such a run is next, whatever its posted time. */
export const LIVE_CALLS: ReadonlySet<ClassRowKind> = new Set<ClassRowKind>([
  'come-to-gate',
  'at-gate',
  'in-ring',
]);

/** What can tell two same-named classes of one dog apart, in the order a person reads them. */
const CLASS_DISCRIMINATORS: ReadonlyArray<(cls: MyShowClass) => string | null> = [
  cls => formatTrialIdentity(cls.trialName, cls.trialNumber),
  // formatTrialIdentity drops a number the name already contains ("Saturday 12/12" holds "1").
  cls => (cls.trialNumber?.trim() ? `#${cls.trialNumber.trim()}` : null),
  cls => (cls.startTime ? `at ${formatClassTime(cls.startTime)}` : null),
];

/**
 * A class's name, made unique among the dog's classes so a check-in or retry always says which
 * one it means (two trials of one show run the same class). Each discriminator is added only
 * while another same-named class still matches on everything shown so far: the trial identity
 * first, then the raw trial number, then the posted start time.
 */
export function todayClassLabel(cls: MyShowClass, dog: MyShowDog): string {
  let twins = dog.classes.filter(other => other.id !== cls.id && other.name === cls.name);
  const parts = [cls.name];
  for (const discriminate of CLASS_DISCRIMINATORS) {
    if (twins.length === 0) break;
    const value = discriminate(cls);
    if (!twins.some(other => discriminate(other) !== value)) continue;
    if (value) parts.push(value);
    twins = twins.filter(other => discriminate(other) === value);
  }
  return parts.join(' · ');
}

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
  /** The dog's key in its show's `dogs`, for its day check-in. */
  dogKey: string;
  /** The class row itself: the one-class check-in writes it. */
  cls: MyShowClass;
  /** The same row state My Shows' class row shows (check in, checked in, at the gate...). */
  rowKind: ClassRowKind;
}

/**
 * One dog's day check-in at one show, from the same `todayCheckIn` the dog card reads, so the
 * panel and the card can never offer different classes.
 */
export interface TodayDog {
  key: string;
  dogName: string;
  dog: MyShowDog;
  /** Classes the day check-in would write now; empty when none is open. */
  targets: MyShowClass[];
  /** "Check in Willow for all 2 classes today". */
  label: string;
  /** "Checked in for 1 of 2 today", once any class is checked in. */
  confirmation: string | null;
  /** Every class the dog has today is checked in: the row reads "Willow checked in". */
  allCheckedIn: boolean;
}

/** A class this dog has finished today: its result, or "Run complete" until one is posted. */
export interface TodayFinishedRun {
  key: string;
  dogId: string;
  dogName: string;
  className: string;
  cls: MyShowClass;
  /** The class's order, so the result reveal carries the owning dog's armband. */
  order: MyEntry | undefined;
}

/** One show running today, with what each dog still has to run and what it has finished. */
export interface TodayShow {
  showId: string;
  showName: string;
  /** "Topeka, KS", or undefined when the show carries no city. */
  place: string | undefined;
  /** The venue's Directions link; null when the show carries no address. */
  directionsUrl: string | null;
  /** Today's finished classes, in the show's dog order then class order. */
  finished: TodayFinishedRun[];
  /** Dogs with classes still to run today, in the show's dog order. */
  dogs: TodayDog[];
  /** The show's later days for this exhibitor ("Later this show"), soonest first. */
  laterDays: LaterShowDay[];
}

export interface TodayPanelModel {
  /** Shows running today for the exhibitor, the next run's show first. Empty: no panel. */
  shows: TodayShow[];
  /** A run being called now, else the soonest timed run; null when there is neither. */
  next: TodayRun | null;
  /**
   * Every run with a live call (come to gate, at gate, in the ring), timed ones first by start.
   * Each gets its own top card (MYK9-3433); `next` is the first of them when there is one.
   */
  calls: TodayRun[];
  /** The other timed runs, soonest first. */
  later: TodayRun[];
  /** Runs with no posted start time, in show then dog order. */
  untimed: TodayRun[];
  /** Today's date as the trial calendar reads it ("Sat, Jan 16"), when known. */
  dayLabel: string | undefined;
  /**
   * `showId:dogId` of every dog the panel carries a day check-in for. The dog card leaves its day
   * button to the panel for these, so one dog never offers the same check-in twice.
   */
  dayCheckInKeys: ReadonlySet<string>;
}

const EMPTY: TodayPanelModel = {
  shows: [],
  next: null,
  calls: [],
  later: [],
  untimed: [],
  dayLabel: undefined,
  dayCheckInKeys: new Set(),
};

/** Trials carry a resolved zone; the migration default covers legacy rows (as dayCheckIn). */
const DEFAULT_TIMEZONE = 'America/New_York';

/**
 * The real instant a class starts: its posted wall-clock time on the trial's calendar day, in
 * the trial's own zone. Null when no time is posted. Comparing instants, never bare clock times,
 * keeps 11:15 AM Mountain after 11:00 AM Central on a two-zone day.
 */
function startInstant(cls: MyShowClass): number | null {
  const at = cls.startTime ? parseStoredClockTime(cls.startTime) : null;
  const date = cls.trialDate;
  if (at === null || !date || Number.isNaN(date.getTime())) return null;
  return zonedTimeToUtcDate(
    {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: Math.floor(at / 60),
      minute: at % 60,
      second: 0,
      millisecond: 0,
    },
    cls.trialTimezone || DEFAULT_TIMEZONE
  ).getTime();
}

function placeOf(group: MyShowGroup): string | undefined {
  const city = group.location?.city?.trim();
  const state = group.location?.state?.trim();
  if (!city) return undefined;
  return state ? `${city}, ${state}` : city;
}

/** The venue's Directions link, from the street address when there is one (as the show card). */
function directionsOf(group: MyShowGroup): string | null {
  const street = group.location?.street?.trim();
  const address =
    street ||
    formatVenueAddress([group.location?.venue, group.location?.city, group.location?.state]);
  return address ? buildVenueMapsUrls(address).directionsUrl : null;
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

export function buildTodayPanel(
  groups: readonly MyShowGroup[],
  now: Date,
  selfCheckinByClassId?: Record<string, boolean> | undefined
): TodayPanelModel {
  const shows: TodayShow[] = [];
  const timed: Array<{ run: TodayRun; at: number; showIndex: number }> = [];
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
      directionsUrl: directionsOf(group),
      finished: [],
      dogs: [],
      laterDays: [],
    };
    // The one check-in context My Shows builds for a show, so every gate agrees with the card.
    const ctx = buildDayCheckInContext(group, now, selfCheckinByClassId);
    const showIndex = shows.length;
    const ordersById = new Map(group.orders.map(order => [order.id, order]));
    let entered = false;
    for (const dog of group.dogs) {
      const todays = todaysClasses(dog.classes, now);
      if (todays.length === 0) continue;
      entered = true;
      dayLabel ??= trialDayLabel(todays[0]!);
      const outstanding = todays.filter(isOutstandingClass);
      for (const cls of todays.filter(cls => !isOutstandingClass(cls))) {
        show.finished.push({
          key: cls.id,
          dogId: dog.dogId,
          dogName: dog.dogName,
          className: todayClassLabel(cls, dog),
          cls,
          order: ordersById.get(cls.orderId),
        });
      }
      if (outstanding.length === 0) continue;
      // The page passes every order, never a filtered list, so the write scope is the whole day.
      const day = todayCheckIn(dog, ctx, group.orders);
      show.dogs.push({
        key: dog.id,
        dogName: dog.dogName,
        dog,
        targets: day.targets,
        label: day.label,
        confirmation: day.confirmation,
        allCheckedIn: day.allCheckedIn,
      });
      for (const cls of outstanding) {
        const run: TodayRun = {
          key: cls.id,
          showId: group.showId,
          showName: group.showName,
          dogName: dog.dogName,
          armband: dog.armband,
          className: todayClassLabel(cls, dog),
          classId: cls.classId,
          startTime: cls.startTime,
          ring: cls.ring,
          runOrder: cls.runOrder != null && cls.runOrder > 0 ? cls.runOrder : undefined,
          dogKey: dog.id,
          cls,
          rowKind: deriveClassRowState(cls, ctx).kind,
        };
        const at = startInstant(cls);
        if (at === null) untimed.push(run);
        else timed.push({ run, at, showIndex });
      }
    }
    if (entered) shows.push({ ...show, laterDays: laterThisShow(group, now) });
  }
  if (shows.length === 0) return EMPTY;

  // Soonest start first. Two dogs in one class share its start time, so the secretary's posted
  // running order decides between them; a dog with no posted order goes after one with an order.
  timed.sort(
    (a, b) =>
      a.at - b.at ||
      (a.run.runOrder ?? Number.MAX_SAFE_INTEGER) - (b.run.runOrder ?? Number.MAX_SAFE_INTEGER) ||
      a.showIndex - b.showIndex
  );
  const runs = timed.map(item => item.run);
  const calls = [...runs, ...untimed].filter(run => LIVE_CALLS.has(run.rowKind));
  const next = calls[0] ?? runs[0] ?? null;
  // The next run's show leads, so its Ringside link is the first one.
  const ordered = next
    ? [
        ...shows.filter(s => s.showId === next.showId),
        ...shows.filter(s => s.showId !== next.showId),
      ]
    : shows;
  const dayCheckInKeys = new Set(
    ordered.flatMap(show => show.dogs.map(dog => `${show.showId}:${dog.dog.dogId}`))
  );
  const rest = (list: TodayRun[]) => list.filter(run => run !== next && !calls.includes(run));
  return {
    shows: ordered,
    next,
    calls,
    later: rest(runs),
    untimed: rest(untimed),
    dayLabel,
    dayCheckInKeys,
  };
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
