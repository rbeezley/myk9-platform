// MYK9-3423: is a random-draw show's draw due, and what does Needs Attention say about it?
// Pure: the caller passes what the server answered. `ended` is the server's own rule
// (`show_draw_period_ended`: draw period over and no draw yet), never worked out here.

import { entryPickDay } from '@/features/_shared/entryWindowPick';
import { drawPeriodEnd } from '@/features/premium/premiumEntryTerms';
import { zonedTimeToUtcDate } from '@/features/lifecycle-emails/schedule';
import { formatTime, formatWeekdayMonthDay } from '@/lib/format/dates';

export interface ShowDrawFacts {
  status: string | null;
  ended: boolean;
  drawCloseDate: string | null;
  drawCloseTime: string | null;
  entryOpenDate: string | null;
  entryOpenTime: string | null;
  entryCloseDate: string | null;
  entryCloseTime: string | null;
  /** shows.draw_held_on / draw_held_time: the announced draw day and time. */
  heldOn: string | null;
  heldTime: string | null;
}

export interface DrawDue {
  label: string;
  reason: string;
}

/**
 * The statuses the server will run a draw on. 'upcoming' is the older name its draw functions
 * still accept; a draft cannot take entries yet, and a closed or cancelled show never draws.
 */
export function canDraw(status: string | null): boolean {
  return status === 'published' || status === 'upcoming';
}

/** The instant of a wall-clock day and time in the show's zone. */
function instantOf(day: string, time: string | null, timeZone: string): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const [hour = 0, minute = 0] = (time ?? '').split(':').map(Number);
  return zonedTimeToUtcDate(
    { year, month, day: date, hour, minute, second: 0, millisecond: 0 },
    timeZone
  );
}

export function buildDrawDue(facts: ShowDrawFacts, now: Date, timeZone: string): DrawDue | null {
  if (!canDraw(facts.status) || !facts.ended) return null;

  // Null when the draw period ends with entries, including an end the server ignores.
  const ownEnd = drawPeriodEnd({ ...facts, drawRan: false });
  const closeDay = entryPickDay(facts.entryCloseDate);
  const endDay = ownEnd?.day ?? closeDay;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  // Only say entries are paused when they would otherwise be open. On the closing day itself the
  // line is left out rather than guessed at.
  const paused = ownEnd !== null && (closeDay === null || today < closeDay);

  const heldDay = entryPickDay(facts.heldOn);
  const announced = heldDay ? instantOf(heldDay, facts.heldTime, timeZone) : null;
  const early = announced !== null && now < announced;

  const reason = [
    endDay ? `The draw period ended ${formatWeekdayMonthDay(endDay)}.` : 'The draw period ended.',
    'Enter every mailed entry received by then first.',
    paused ? 'Online entries are paused until the draw runs.' : null,
    early && heldDay
      ? `You announced the draw for ${formatWeekdayMonthDay(heldDay)}${
          facts.heldTime ? ` at ${formatTime(announced, timeZone)}` : ''
        }.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');

  return { label: early ? 'Prepare for the random draw' : 'Run the random draw', reason };
}
