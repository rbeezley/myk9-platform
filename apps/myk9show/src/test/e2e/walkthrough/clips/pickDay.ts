import { type Locator } from '@playwright/test';
import type { ClipRun } from '../clipRecorder';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The calendar's name for a day: "January 23rd, 2027". */
export function dayLabel(date: Date): string {
  const d = date.getDate();
  const suffix = d % 100 >= 11 && d % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][d % 10] ?? 'th');
  return `${MONTHS[date.getMonth()]} ${d}${suffix}, ${date.getFullYear()}`;
}

/** Today plus `days`, at noon so a daylight-saving change cannot move the date. */
export function daysFromToday(days: number): Date {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date;
}

/**
 * Clicks a day in an open date picker, paging forward until the month shows. The picker opens
 * on the current month, so a day weeks away is not on screen when it opens.
 */
export async function pickDay(
  c: Pick<ClipRun<string>, 'click'>,
  dialog: Locator,
  date: Date,
  afterMs: number
) {
  const day = dialog.getByRole('button', { name: new RegExp(dayLabel(date)) });
  for (let page = 0; page < 14 && (await day.count()) === 0; page++) {
    await c.click(dialog.getByRole('button', { name: 'Next Month' }), 250);
  }
  await c.click(day, afterMs);
}
