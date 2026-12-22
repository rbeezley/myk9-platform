/**
 * "Today" for the My Shows show-day check-in gate — always the TRIAL's calendar
 * day in the TRIAL's timezone, never the device's (D8).
 *
 * `EntryClass.trialDate` is built by `parseShowDate`, which turns the
 * `trials.date` CALENDAR column into a LOCAL-midnight `Date`. So the calendar
 * day it represents is read with the local getters (`getFullYear` / `getMonth`
 * / `getDate`) — never by formatting that instant in another zone, which would
 * shift it across midnight. `now`, by contrast, is a real instant, so its
 * calendar day is read through `Intl` in the trial's zone. The Eastern-device /
 * Pacific-trial case is pinned in the tests.
 *
 * @module MyEntriesPage/modules/dayCheckIn
 */

import { entryWindowPhase, resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { isClassCheckInEligible } from './entryNextAction';
import {
  indexOrdersById,
  type MyShowClass,
  type MyShowDog,
  type MyShowGroup,
} from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import {
  calendarDayInZone,
  calendarDayOf,
  hasUsableDate,
  isLastDayPastInZones,
  LAST_ZONE_TO_ROLL_OVER,
} from './showPastInZones';

export { calendarDayOf };

/** Trials carry a resolved zone; the migration default covers legacy rows. */
export const DEFAULT_TIMEZONE = 'America/New_York';

/**
 * Whether a class's trial day is `now`: `today`, `not-today`, or `unknown` when
 * the class carries no usable trial date (an entry can replicate before its
 * trial or class does). The ONE day decision: every surface reads it, so
 * "unknown" is never silently folded into "not today".
 */
export type TrialDayState = 'today' | 'not-today' | 'unknown';

/** The trial's calendar day against `now`, reckoned in the trial's timezone. */
export function trialDayState(
  trialDate: Date | undefined,
  trialTimezone: string | undefined,
  now: Date
): TrialDayState {
  if (!hasUsableDate(trialDate)) return 'unknown';
  return calendarDayOf(trialDate) === calendarDayInZone(now, trialTimezone || DEFAULT_TIMEZONE)
    ? 'today'
    : 'not-today';
}

/** Is the trial's day known and equal to `now`'s? False while the day is unknown. */
export function isTrialDayToday(
  trialDate: Date | undefined,
  trialTimezone: string | undefined,
  now: Date
): boolean {
  return trialDayState(trialDate, trialTimezone, now) === 'today';
}

/**
 * Is the entry-close MOMENT already behind us (MYK9-2688)? The window closes one minute
 * after the show's stored close time on the close day, in the show's entry-window zone,
 * as the server resolves it (`private.show_entry_window`, here the shared
 * `resolveEntryWindow`). With no stored time the close time is the 23:59 default, which is
 * the end of the close day: the old inclusive-day rule. Comparing instants never retires
 * the controls at 00:00 on the close date (Codex, PR #2201).
 *
 * `trialTimezone` may be UNDEFINED before the show relation replicates. The honest answer
 * then is "only once every zone agrees", and the zone that agrees last is the westernmost,
 * UTC-12: when the moment THERE is past the close, it is past everywhere on earth.
 * Guessing a zone instead would close the window up to three hours early for a western
 * show and take the exhibitor's edit control with it (Codex, PR #2201 rounds five and six).
 */
export function isEntryCloseDayPast(
  entryCloseDate: Date | undefined,
  trialTimezone: string | undefined,
  now: Date,
  entryCloseTime?: string | null
): boolean {
  if (!entryCloseDate || Number.isNaN(entryCloseDate.getTime())) return false;
  const window = resolveEntryWindow(
    { entryCloseDate: calendarDayOf(entryCloseDate), entryCloseTime },
    trialTimezone || LAST_ZONE_TO_ROLL_OVER
  );
  return entryWindowPhase(window, now) === 'closed';
}

/**
 * Is this order's entry window closed at `now`? The one order-level reading of
 * `isEntryCloseDayPast`. The close day, time and zone are the SHOW's (the first trial's
 * zone, the primary trial the server guard resolves), carried on the order as
 * `entryWindowTimezone`; never the trials of the classes the order holds, because an
 * exhibitor entered only in a later trial must get the same answer the RPC gives. The zone
 * stays UNDEFINED before the show relation replicates, so the unknown-zone fallback above
 * applies. `myEntryCardState` and the Change class switch both read it.
 */
export function isOrderEntryClosePast(
  order: Pick<MyEntry, 'entryCloseDate' | 'entryCloseTime' | 'entryWindowTimezone'>,
  now: Date
): boolean {
  return isEntryCloseDayPast(
    order.entryCloseDate,
    order.entryWindowTimezone,
    now,
    order.entryCloseTime
  );
}

/** Is the trial's calendar day still ahead of `now` in the trial's timezone? */
export function isTrialDayAhead(
  trialDate: Date | undefined,
  trialTimezone: string | undefined,
  now: Date
): boolean {
  if (!trialDate || Number.isNaN(trialDate.getTime())) return false;
  return calendarDayOf(trialDate) > calendarDayInZone(now, trialTimezone || DEFAULT_TIMEZONE);
}

/**
 * Is the trial's calendar day already behind `now` in the trial's timezone?
 * False when the class carries no (valid) trial date. The one "this day is
 * over" rule: My Entries' "not run" row and the show page's run schedule both
 * read it.
 */
export function isTrialDayPast(
  trialDate: Date | undefined,
  trialTimezone: string | undefined,
  now: Date
): boolean {
  if (!trialDate || Number.isNaN(trialDate.getTime())) return false;
  return calendarDayOf(trialDate) < calendarDayInZone(now, trialTimezone || DEFAULT_TIMEZONE);
}

/**
 * The weekday name of the trial's calendar day ("Saturday"), or `undefined`
 * when the class carries no trial date.
 *
 * The instant handed to `Intl` is midday UTC on that calendar day, so reading
 * it back in the trial's zone lands on the same day for every offset inside
 * ±12h — i.e. every zone a North American dog show runs in.
 */
export function weekdayLabel(
  trialDate: Date | undefined,
  trialTimezone: string | undefined
): string | undefined {
  if (!trialDate || Number.isNaN(trialDate.getTime())) return undefined;
  const midday = Date.UTC(trialDate.getFullYear(), trialDate.getMonth(), trialDate.getDate(), 12);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: trialTimezone || DEFAULT_TIMEZONE,
    weekday: 'long',
  }).format(midday);
}

/** A class carries no check-in state yet. `'no-status'` is the DB's "not set". */
export function hasNoCheckInState(cls: MyShowClass): boolean {
  return cls.checkInStatus === undefined || cls.checkInStatus === 'no-status';
}

export interface DayCheckInContext {
  now: Date;
  /** The dog's owning order cards, keyed by `MyShowClass.orderId`. */
  ordersById: Record<string, MyEntry>;
  /** Resolved self-check-in cascade by class id; missing entries default open. */
  selfCheckinByClassId?: Record<string, boolean> | undefined;
  /** Whether the show's last day is already behind us. */
  isPastShow: boolean;
}

/** The show's last day: its end date, else its start date. Undefined when undated. */
export function showLastDayOf(group: MyShowGroup): Date | undefined {
  const order = group.orders[0];
  const lastDay = order?.showEndDate ?? order?.showDate;
  return hasUsableDate(lastDay) ? lastDay : undefined;
}

/**
 * Is the show's last day (its end date, else its start date) behind `now` in
 * EVERY trial's own zone?
 *
 * The show's own dates decide, never the exhibitor's entered classes: a
 * multi-day show where only an early day was entered is still running. Each
 * trial with a known date is reckoned in its own zone, so an eastern trial
 * that is over never ends a western one still on its final day. With no zoned
 * trial replicated the answer is "only once every zone agrees" (UTC-12, as
 * `isEntryCloseDayPast`). An undated show is never past. My Shows' sections,
 * its Upcoming filter and the check-in gate all read this one rule.
 */
export function isShowPastInTrialZones(group: MyShowGroup, now: Date): boolean {
  return isLastDayPastInZones(showLastDayOf(group), showTrialZones(group), now);
}

/** The zones of the show's trials that have replicated with a usable date. */
export function showTrialZones(group: MyShowGroup): string[] {
  const zones: string[] = [];
  for (const dog of group.dogs) {
    for (const cls of dog.classes) {
      if (cls.trialTimezone && hasUsableDate(cls.trialDate)) zones.push(cls.trialTimezone);
    }
  }
  return zones;
}

/**
 * The one way to build a show's check-in context. My Shows and every card that
 * summarises it (Home's "Your entries today") call this, so a row can never say
 * "Check in" where My Shows offers none.
 */
export function buildDayCheckInContext(
  group: MyShowGroup,
  now: Date,
  selfCheckinByClassId: Record<string, boolean> | undefined
): DayCheckInContext {
  return {
    now,
    ordersById: indexOrdersById(group),
    selfCheckinByClassId,
    isPastShow: isShowPastInTrialZones(group, now),
  };
}

/** Is the class's own class-scoped self-check-in toggle open? */
export function isSelfCheckinEnabled(
  cls: MyShowClass,
  selfCheckinByClassId: Record<string, boolean> | undefined
): boolean {
  if (!cls.classId) return true;
  return selfCheckinByClassId?.[cls.classId] ?? true;
}

/**
 * Would this class be eligible for self check-in AT ALL — entry accepted,
 * class entered, not unresolved, self check-in toggle open — regardless of
 * whether its trial day has arrived yet?
 *
 * The non-day-specific half of `isClassCheckInAvailableToday`'s gate, split
 * out so a row that is still AHEAD of its trial day can tell the difference
 * between "check-in will be available" and "check-in never will be, no
 * matter what day it is" (a pending entry, a disabled self-check-in toggle,
 * an unresolved class) — MYK9-568 round 3: promising check-in from the wrong
 * one is a false promise a paid, still-pending exhibitor sees every day.
 */
export function isClassCheckInEligibleAnyDay(cls: MyShowClass, ctx: DayCheckInContext): boolean {
  const order = ctx.ordersById[cls.orderId];
  if (!order || !isClassCheckInEligible(order, cls)) return false;
  return isSelfCheckinEnabled(cls, ctx.selfCheckinByClassId);
}

/**
 * Can this one class be checked in right now from My Shows?
 *
 * Every clause of the spec's gate, in one place, so the day button and the row
 * link can never disagree: not past, trial day is today in the trial's zone,
 * check-in eligible by the existing rule, no state yet, toggle open.
 */
export function isClassCheckInAvailableToday(cls: MyShowClass, ctx: DayCheckInContext): boolean {
  if (ctx.isPastShow) return false;
  const order = ctx.ordersById[cls.orderId];
  const showLastDay = order?.showEndDate ?? order?.showDate;
  // The class's OWN trial zone decides whether its show is over for it.
  if (
    cls.trialTimezone &&
    hasUsableDate(showLastDay) &&
    calendarDayInZone(ctx.now, cls.trialTimezone) > calendarDayOf(showLastDay)
  ) {
    return false;
  }
  if (!isTrialDayToday(cls.trialDate, cls.trialTimezone, ctx.now)) return false;
  if (!isClassCheckInEligibleAnyDay(cls, ctx)) return false;
  return hasNoCheckInState(cls);
}

export interface DayCheckInTargets {
  /** The classes the day button will check in, in class order. Possibly empty. */
  classes: MyShowClass[];
  /** Weekday of those classes' trial day, for the button label. */
  weekday: string | undefined;
}

/**
 * The classes a dog's one-tap "Check in for <weekday>" button would write.
 *
 * Only today's classes, only ones with no state, only ones the cascade allows —
 * so a half-finished batch can simply be re-derived and retried.
 */
export function deriveDayCheckInTargets(dog: MyShowDog, ctx: DayCheckInContext): DayCheckInTargets {
  const classes = dog.classes.filter(cls => isClassCheckInAvailableToday(cls, ctx));
  return {
    classes,
    weekday: classes[0] ? weekdayLabel(classes[0].trialDate, classes[0].trialTimezone) : undefined,
  };
}
