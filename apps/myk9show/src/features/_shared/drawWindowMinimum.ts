// MYK9-3070: a random-draw show keeps entries open at least 7 days before the draw (AKC and UKC).
// The same rule as the database trigger private.enforce_draw_window_minimum (migration
// 20261216171700): the draw period end (the earlier of the draw period end and the entry close,
// as private.show_draw_closes_at reads it) must be at least 7 days after entries open. Both ends
// are the show's own wall-clock moments (day + time, no time zone), so the browser and the
// server cannot disagree. Nothing to measure (no opening day, no end) is not a problem here.
import {
  DEFAULT_ENTRY_CLOSE_TIME,
  DEFAULT_ENTRY_OPEN_TIME,
  normalizeEntryTime,
} from './entryWindowMoment';
import { entryPickDay } from './entryWindowPick';

export const DRAW_WINDOW_MINIMUM_DAYS = 7;

export interface DrawWindowFields {
  entryOpenDate?: string | null | undefined;
  entryOpenTime?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
  drawCloseDate?: string | null | undefined;
  drawCloseTime?: string | null | undefined;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A wall-clock moment as UTC milliseconds (only ever compared with its peers), or null with no day. */
function moment(
  day: string | null | undefined,
  time: string | null | undefined,
  fallback: string
): number | null {
  const picked = entryPickDay(day);
  if (!picked) return null;
  const [year, month, date] = picked.split('-').map(Number);
  const [hour, minute] = normalizeEntryTime(time, fallback).split(':').map(Number);
  return Date.UTC(year!, month! - 1, date!, hour!, minute!);
}

/** The earliest moment the draw period may end (wall clock, as UTC ms), or null when it is long enough or cannot be measured. */
export function drawWindowEarliestEnd(fields: DrawWindowFields): number | null {
  const open = moment(fields.entryOpenDate, fields.entryOpenTime, DEFAULT_ENTRY_OPEN_TIME);
  if (open === null) return null;
  const close = moment(fields.entryCloseDate, fields.entryCloseTime, DEFAULT_ENTRY_CLOSE_TIME);
  const draw = moment(fields.drawCloseDate, fields.drawCloseTime, DEFAULT_ENTRY_CLOSE_TIME);
  // A draw period end at or before entries open is ignored: the period ends with entries.
  const end = draw === null || draw <= open ? close : close === null ? draw : Math.min(draw, close);
  if (end === null) return null;
  const earliest = open + DRAW_WINDOW_MINIMUM_DAYS * DAY_MS;
  return end < earliest ? earliest : null;
}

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

/** `March 8, 2027 at 9:00 AM`, the wording the database refusal uses. */
export function formatDrawWindowMoment(ms: number): string {
  const d = new Date(ms);
  const hour24 = d.getUTCHours();
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minute = String(d.getUTCMinutes()).padStart(2, '0');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()} at ${hour12}:${minute} ${hour24 < 12 ? 'AM' : 'PM'}`;
}

/** The plain explanation for a window that is too short, or null. */
export function drawWindowProblem(fields: DrawWindowFields): string | null {
  const earliest = drawWindowEarliestEnd(fields);
  if (earliest === null) return null;
  return `A random draw needs entries open for at least ${DRAW_WINDOW_MINIMUM_DAYS} days before the draw. Move the end of the draw period (or the entry close) to ${formatDrawWindowMoment(earliest)} or later, or open entries earlier.`;
}

/**
 * The database's own plain refusal of a short window (SQLSTATE 22023, trigger
 * enforce_draw_window_minimum), or null for any other failure. Every writer of the gated columns
 * shows this instead of a generic "try again".
 */
export function drawWindowRefusalMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === '22023' &&
    typeof message === 'string' &&
    message.startsWith('A random draw needs entries open')
    ? message
    : null;
}
