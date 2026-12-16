/**
 * MYK9-3065: the one client copy of "can this show take day-of entries?". It mirrors
 * `private.day_of_entry_close_problem` (migration 20261215041300), which is the backstop:
 * a club that takes day-of entries closes on the first trial day, no earlier than one hour
 * before that trial starts (AKC Regulations for Scent Work, Ch. 3 s.11).
 *
 * Everything is a wall-clock comparison. The close time and a trial's planned start are both
 * read in the first trial's zone, so no zone arithmetic is needed. `undefined` from a check
 * means "cannot judge" (no close date, no trial, no start time that reads as a clock time),
 * exactly as the server treats it.
 */
import { utcCalendarDate } from '@/features/_shared/isDayOfShowEntry';

export type DayOfEntryProblem = 'close_not_event_day' | 'close_too_early';

export interface DayOfEntryTrial {
  /** `trials.date`, `YYYY-MM-DD`. */
  date: string;
  /** `trials.planned_start_time`: free text such as "9:00 AM" or "09:00". */
  plannedStartTime?: string | null | undefined;
}

export interface DayOfEntryInput {
  /** `shows.entry_close_date`: timestamptz at midnight UTC, or a bare `YYYY-MM-DD`. */
  entryCloseDate?: string | null | undefined;
  /** `shows.entry_close_time`: `HH:MM` or `HH:MM:SS`. */
  entryCloseTime?: string | null | undefined;
  trials: readonly DayOfEntryTrial[];
}

/** One hour, in minutes: the earliest a day-of close may be before the trial starts. */
export const DAY_OF_CLOSE_LEAD_MINUTES = 60;

/** Minutes after midnight for "9:00 AM", "2:30 pm", "14:30" or "09:00"; null when it is not a clock time. */
export function clockTextToMinutes(text: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/.exec((text ?? '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const meridiem = match[3]?.toUpperCase();
  const hour24 = meridiem === undefined ? hour : (hour % 12) + (meridiem === 'PM' ? 12 : 0);
  return hour24 * 60 + minute;
}

/** The first trial day and the earliest readable planned start on it, in minutes. */
function firstTrialDay(
  trials: readonly DayOfEntryTrial[]
): { day: string; start: number | null } | null {
  const days = trials.map(trial => trial.date.slice(0, 10)).filter(Boolean);
  if (days.length === 0) return null;
  const day = days.reduce((a, b) => (a < b ? a : b));
  const starts = trials
    .filter(trial => trial.date.slice(0, 10) === day)
    .map(trial => clockTextToMinutes(trial.plannedStartTime))
    .filter((minutes): minutes is number => minutes !== null);
  return { day, start: starts.length > 0 ? Math.min(...starts) : null };
}

/** The first problem with closing a day-of-entry show at this moment, or undefined when it is fine or unknown. */
export function dayOfEntryCloseProblem(input: DayOfEntryInput): DayOfEntryProblem | undefined {
  const closeDay = utcCalendarDate(input.entryCloseDate);
  const first = firstTrialDay(input.trials);
  if (!closeDay || !first) return undefined;
  if (closeDay !== first.day) return 'close_not_event_day';
  const closeMinutes = clockTextToMinutes(input.entryCloseTime);
  if (first.start !== null && closeMinutes !== null) {
    if (closeMinutes < Math.max(first.start - DAY_OF_CLOSE_LEAD_MINUTES, 0))
      return 'close_too_early';
  }
  return undefined;
}

/** What the secretary reads when the close cannot work with day-of entries. */
export function dayOfEntryProblemText(problem: DayOfEntryProblem): string {
  return problem === 'close_not_event_day'
    ? 'Day-of entries need entries to close on the first trial day. Change the closing date under Important Dates on the Basic Info tab first.'
    : 'Day-of entries cannot close earlier than one hour before the first trial starts. Change the closing time under Important Dates on the Basic Info tab first.';
}

/** The refusal hint the database sends back, when a save is refused anyway. */
export function dayOfEntryProblemFromHint(hint: unknown): DayOfEntryProblem | undefined {
  return hint === 'close_not_event_day' || hint === 'close_too_early' ? hint : undefined;
}

/** The public entry address a QR code opens: the existing registration, no new page. */
export function showEntryUrl(showId: string): string {
  return `https://myk9show.com/shows/${showId}/register`;
}
