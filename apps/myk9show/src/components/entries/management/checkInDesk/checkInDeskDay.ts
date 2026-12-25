/**
 * The Check-in desk's show-day view (MYK9-3588): which days the show has, and where each dog and
 * exhibitor stands on the chosen one. Counting only: who MAY be checked in stays with
 * `peopleRoster.ts` and `checkInDeskModel.ts`.
 */
import { isTrialDateToday } from '@/features/_shared/trialDateEligibility';
import { formatMonthDay, formatWeekdayShort } from '@/lib/format/dates';
import { EntryStatus } from '@/types/show-registration-types';
import type { CheckInStatus } from '@myk9/core';
import { TERMINAL_CLASS_STATUSES } from './deskEditable';
import type {
  PeopleRosterClassInfo,
  PeopleRosterClassRow,
  PeopleRosterPerson,
} from './peopleRoster';

/** Checked in, or further on: all of these dogs are at the show. */
export const ARRIVED: ReadonlySet<CheckInStatus> = new Set([
  'checked-in',
  'at-gate',
  'come-to-gate',
  'in-ring',
  'completed',
]);

export interface DeskDays {
  /** Show days (`YYYY-MM-DD`) with a class, oldest first. */
  all: string[];
  /** The day that is today by the trial's clock, if the show runs today. */
  today: string | null;
  /** The day the desk opens on: today, else the next day, else the last. */
  fallback: string | null;
  /** Where a run COUNTS: a cancelled class counts on no day. */
  dayOfClass: ReadonlyMap<string, string>;
  /** Where a run is SHOWN: a cancelled class still sits under its own date. */
  dateOfClass: ReadonlyMap<string, string>;
}

export function buildDeskDays(classes: readonly PeopleRosterClassInfo[], now: Date): DeskDays {
  const dayOfClass = new Map<string, string>();
  const dateOfClass = new Map<string, string>();
  let today: string | null = null;
  for (const cls of classes) {
    if (!cls.trialDate) continue;
    const day = cls.trialDate.slice(0, 10);
    dateOfClass.set(cls.id, day);
    if (cls.cancelled) continue;
    dayOfClass.set(cls.id, day);
    if (isTrialDateToday(cls.trialDate, cls.timezone, now)) today = day;
  }
  const all = [...new Set(dayOfClass.values())].sort();
  const nowKey = now.toISOString().slice(0, 10);
  const fallback = today ?? all.find(day => day >= nowKey) ?? all.at(-1) ?? null;
  return { all, today, fallback, dayOfClass, dateOfClass };
}

/** "Wed Mar 10" */
export function deskDayName(day: string): string {
  return `${formatWeekdayShort(day)} ${formatMonthDay(day)}`;
}

/** "Today · Wed Mar 10", or the day alone. */
export function deskDayTitle(day: string, today: string | null): string {
  return day === today ? `Today · ${deskDayName(day)}` : deskDayName(day);
}

/** A show with no run today has no other day to protect, so its desk counts as today. */
export function isViewingToday(days: DeskDays, day: string | null): boolean {
  return !days.today || day === days.today;
}

/** The rows of `rows` whose class runs on `day`; every row when the show has no dated class. */
export function rowsOnDay(
  rows: readonly PeopleRosterClassRow[],
  days: DeskDays,
  day: string | null
): PeopleRosterClassRow[] {
  if (!day) return [...rows];
  return rows.filter(
    row => days.dayOfClass.get(row.sourceClass.classId ?? row.sourceClass.id) === day
  );
}

/**
 * The runs a day's view lists: that day's, and any with no date, which is never folded away
 * because nobody could tell which day to open for it.
 */
export function rowIdsShownOnDay(
  rows: readonly PeopleRosterClassRow[],
  days: DeskDays,
  day: string | null
): Set<string> {
  return new Set(
    rows
      .filter(row => {
        const date = days.dateOfClass.get(row.sourceClass.classId ?? row.sourceClass.id);
        return !day || !date || date === day;
      })
      .map(row => row.id)
  );
}

/** A run the dog is still expected for: accepted, and neither pulled nor scratched. */
function expected(row: PeopleRosterClassRow): boolean {
  const { entryStatus } = row.sourceEntry;
  return (
    (entryStatus === EntryStatus.ACCEPTED || entryStatus === EntryStatus.COMPLETED) &&
    !TERMINAL_CLASS_STATUSES.has(row.sourceClass.status) &&
    row.checkInStatus !== 'pulled'
  );
}

function arrived(row: PeopleRosterClassRow): boolean {
  return ARRIVED.has(row.checkInStatus) || Boolean(row.sourceEntry.isScored);
}

export interface DeskTally {
  /** Dogs expected on the day. */
  total: number;
  /** Dogs with every expected run checked in. */
  in: number;
  /** Dogs with some runs checked in and some still waiting. */
  partial: number;
}

/** Where the dogs in `rows` (already narrowed to one day) stand. */
export function tallyDogs(rows: readonly PeopleRosterClassRow[]): DeskTally {
  const dogs = new Map<string, { runs: number; in: number }>();
  for (const row of rows) {
    if (!expected(row)) continue;
    const dog = dogs.get(row.sourceEntry.dogId) ?? { runs: 0, in: 0 };
    dog.runs += 1;
    if (arrived(row)) dog.in += 1;
    dogs.set(row.sourceEntry.dogId, dog);
  }
  const all = [...dogs.values()];
  return {
    total: all.length,
    in: all.filter(dog => dog.in === dog.runs).length,
    partial: all.filter(dog => dog.in > 0 && dog.in < dog.runs).length,
  };
}

/** The whole show's tally for one day; a dog shown under two handlers counts once. */
export function tallyDay(
  people: readonly PeopleRosterPerson[],
  days: DeskDays,
  day: string | null
): DeskTally {
  return tallyDogs(people.flatMap(person => rowsOnDay(person.classRows, days, day)));
}
