/** MYK9-3282: the words and rows of the move-all-trials preview. Pure, so they are testable. */
import { formatTrialDate, formatTrialLabel } from '@myk9/core';
import type { MoveTrialsBlocker, MoveTrialsResult, MoveTrialsWarning } from './moveTrialsApi';

/** `YYYY-MM-DD` plus whole calendar days; never a local instant, so DST cannot move it. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface TrialRow {
  label: string;
  from: string;
  to: string;
}

/** One row per day: trials that share a day share a row, in the server's order. */
export function trialRows(result: Pick<MoveTrialsResult, 'trials' | 'delta_days'>): TrialRow[] {
  const byDay = new Map<string, string[]>();
  for (const trial of result.trials) {
    const label = formatTrialLabel({
      name: trial.name ?? '',
      trialNumber: trial.trial_number ?? '',
    });
    byDay.set(trial.date, [...(byDay.get(trial.date) ?? []), label]);
  }
  return [...byDay].map(([day, labels]) => ({
    label: labels.join(', '),
    from: formatTrialDate(day),
    to: formatTrialDate(addDays(day, result.delta_days)),
  }));
}

/** "Mon, Dec 14, 2026, 8:00 AM"; the time is the stored wall-clock time. */
export function dayAndTime(day: string | null, time: string | null): string {
  if (!day) return 'Not set';
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (!match) return formatTrialDate(day);
  const hour = Number(match[1]);
  return `${formatTrialDate(day)}, ${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

export interface Notice {
  title: string;
  body: string;
}

export const OFFLINE_NOTICE: Notice = {
  title: 'Connect to move the trials',
  body: 'All trials move together or not at all, so this needs a connection.',
};

export const UNSENT_NOTICE: Notice = {
  title: 'Changes are still being sent',
  body: 'This device has changes that have not been sent yet. Wait for them to send, then try again.',
};

export function blockerNotice(
  blocker: MoveTrialsBlocker,
  result: Pick<MoveTrialsResult, 'trials' | 'delta_days'>
): Notice {
  const first = result.trials[0]?.date;
  const newFirst = first ? formatTrialDate(addDays(first, result.delta_days)) : '';
  switch (blocker.code) {
    case 'trial_started':
      return {
        title: 'Cannot move all trials',
        body: `${blocker.trial ?? 'A trial'} has started. Change the day of each trial that has not started.`,
      };
    case 'show_closed':
      return {
        title: 'Cannot move all trials',
        body: 'This show is closed or cancelled, so its trial days cannot change.',
      };
    case 'same_day':
      return { title: 'Pick a different day', body: 'The show already starts on this day.' };
    case 'in_past':
      return { title: 'Pick a later day', body: 'The new first day has already passed.' };
    case 'closes_after_start':
      return {
        title: 'Entries would close after the show starts',
        body: `Entries close ${formatTrialDate(blocker.close ?? '')} and the first trial would be ${newFirst}. Tick the box, or cancel the move and change the entry period first.`,
      };
    case 'day_of_close':
      return {
        title: 'Entries must close on the first trial day',
        body: 'This show takes day-of entries. Tick the box, or cancel the move and turn off day-of entries.',
      };
    case 'draw_ran':
      return {
        title: 'The draw has already run',
        body: 'The entry dates are a record of the draw. Untick the box to move the trials.',
      };
    default:
      return { title: 'Cannot move all trials', body: 'These trials cannot be moved right now.' };
  }
}

export function warningNotice(warning: MoveTrialsWarning): Notice {
  const day = formatTrialDate(warning.day);
  switch (warning.code) {
    case 'entries_close_until':
      return { title: 'Entries are open now', body: `Online entries will close until ${day}.` };
    case 'entries_end_now':
      return { title: 'Entries are open now', body: `Online entries will close, ending ${day}.` };
    case 'entries_reopen':
      return { title: 'Entries will reopen', body: `Online entries reopen until ${day}.` };
  }
}

/** Show dates this move leaves alone, named so the secretary can change them. */
export function datesLeftAlone(result: MoveTrialsResult): string[] {
  const dates: Array<[string, string | null]> = [
    ['Waitlist close', result.waitlist_close],
    ['Withdrawal cutoff', result.withdrawal_cutoff],
    ['Mail-in release', result.mail_in_release],
    ['The draw date', result.draw_held_on],
    ['The early discount end', result.early_discount_ends],
  ];
  return dates.flatMap(([label, day]) =>
    day ? [`${label}, ${formatTrialDate(day.slice(0, 10))}, stays as it is.`] : []
  );
}

export function moveButtonLabel(result: MoveTrialsResult | undefined): string {
  if (result && result.email_count > 0) return 'Move trials and email exhibitors';
  return result ? `Move ${result.trials.length} trials` : 'Move trials';
}
