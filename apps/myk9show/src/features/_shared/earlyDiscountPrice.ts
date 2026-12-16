/**
 * MYK9-3098: has the club's early-entry discount ended? (Owner decision 2026-12-15: the date
 * the premium states sets the price.) The client copy of `private.show_early_discount_over`
 * (migration 20261215224300); checkout's copy is `authoritativeFee.ts`. The shared rows in
 * supabase/tests/myk9_3098_early_discount_price_test.sql run through all three.
 *
 * When it has, a NEW entry pays the show's day-of price. Only the price moves: the entry is
 * still a pre-entry for the registry (`isDayOfShowEntry` and `entries.is_day_of_show` are
 * not touched).
 *
 * The discount is still on its last day; the higher price starts the next calendar day in
 * the show's zone. A discount needs a higher price to end into, so the date changes nothing
 * unless the day-of fee is above the pre-entry fee.
 */
import { currentCalendarDate } from './isDayOfShowEntry';

export interface EarlyDiscountContext {
  /** `shows.early_discount_ends_on`, `YYYY-MM-DD`; null or absent = no discount date. */
  earlyDiscountEndsOn?: string | null | undefined;
  /** IANA zone of the show's first trial. Falls back to the browser's zone. */
  timeZone?: string | null | undefined;
  /** Injectable clock for tests. */
  now?: Date | undefined;
}

/** The discount's last day as `YYYY-MM-DD`, or undefined when there is no usable date. */
export function earlyDiscountLastDay(value: string | null | undefined): string | undefined {
  const day = (value ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
}

/**
 * True when the early-entry discount has ended and the day-of fee is above the pre-entry
 * fee, so a new entry is charged the day-of price.
 */
export function isEarlyDiscountOver(
  context: EarlyDiscountContext,
  preEntryFee: number | null,
  dayOfShowFee: number | null
): boolean {
  const lastDay = earlyDiscountLastDay(context.earlyDiscountEndsOn);
  if (!lastDay || preEntryFee === null || dayOfShowFee === null) return false;
  if (!(dayOfShowFee > preEntryFee)) return false;
  return currentCalendarDate(context.now ?? new Date(), context.timeZone) > lastDay;
}
