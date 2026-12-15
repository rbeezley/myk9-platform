/**
 * Why a judge-day is (or is not) open to online entries (MYK9-3062). Pure: every figure is the
 * server's judge-day capacity row; the only extra input is the show's mail-in release date, which
 * that row does not carry.
 */

import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { overLimitCount } from '@/utils/overLimitLabel';
import { getTodayLocal } from '@/utils/dateLocal';

export type AvailabilityTone = 'open' | 'exhausted' | 'over';

export interface MailInRelease {
  autoRelease: boolean;
  /** ISO date the held spots go back to online entries. */
  releaseDate: string | null;
}

export interface CapacityBreakdown {
  tone: AvailabilityTone;
  /** The release date to show beside the held spots, only while auto release is still ahead. */
  releaseDateIso: string | null;
}

/** The release date is shown only when automatic release is on and the date has not passed. */
export function upcomingReleaseDate(
  release: MailInRelease | undefined,
  todayIso: string = getTodayLocal()
): string | null {
  const iso = release?.releaseDate?.slice(0, 10);
  return release?.autoRelease && iso && iso > todayIso ? iso : null;
}

export function availabilityTone(day: JudgeDayCapacity): AvailabilityTone {
  // The server has no unlimited judge-day: a limit of 0 waitlists every online entry.
  if (day.capacity <= 0) return 'exhausted';
  if (overLimitCount(day.confirmedCount, day.capacity) > 0) return 'over';
  return day.availableSpots > 0 ? 'open' : 'exhausted';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One plain sentence answering "why are dogs being waitlisted?". `releaseLabel` is e.g. "Dec 20". */
export function availabilitySentence(day: JudgeDayCapacity, releaseLabel: string | null): string {
  const held = day.mailInReserved;
  const heldText =
    held > 0
      ? ` ${plural(held, 'spot is', 'spots are')} reserved for mail-in entries${releaseLabel ? ` until ${releaseLabel}` : ''}.`
      : '';
  if (day.capacity <= 0) {
    return 'The daily limit is 0, so every online entry goes to the waitlist. Set the limit in the waitlist settings.';
  }
  switch (availabilityTone(day)) {
    case 'over':
      return `This day is over its limit. Online entries go to the waitlist.${heldText}`;
    case 'open':
      return `${plural(day.availableSpots, 'spot is', 'spots are')} open for online entries.${heldText}`;
    default:
      return `All online spots are taken, so online entries go to the waitlist.${heldText}`;
  }
}
