import type { Show } from '@/types/show-types';
import { getEntryStatus } from '@/utils/entryStatusUtils';

/** How a show's entry status is drawn on a month tile. */
export type MonthDot = 'open' | 'closing' | 'muted';

export interface MonthTile {
  /** `'all'` for the All tile, else `YYYY-MM` (local calendar). */
  key: string;
  /** Short label: `ALL` or a three-letter month. */
  label: string;
  /** Four-digit year, shown only when a tile starts a new year. */
  year: number | null;
  count: number;
  /** One dot per show in date order, capped at `MAX_DOTS`. */
  dots: MonthDot[];
  isPast: boolean;
}

export const MONTHS_BACK = 3;
export const MONTHS_AHEAD = 12;
export const MAX_DOTS = 6;
export const ALL_MONTHS_KEY = 'all';

export type MonthAllScope = 'upcoming' | 'all';

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month key of a local `Date`. */
export function monthKeyOfDate(date: Date): string {
  return keyFor(date.getFullYear(), date.getMonth());
}

/** `YYYY-MM` from local calendar components of a date-only or ISO string. */
export function monthKeyOf(dateValue: string | undefined): string | null {
  if (!dateValue) return null;
  const [year, month] = dateValue.split('T')[0].split('-').map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Whether a URL value is a well-formed month key; anything else is ignored. */
export function isMonthKey(value: string | null | undefined): value is string {
  return typeof value === 'string' && MONTH_KEY_PATTERN.test(value);
}

function keyFor(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function monthTile(key: string, bucket: Show[], isPast: boolean, year: number | null): MonthTile {
  const [tileYear, tileMonth] = key.split('-').map(Number);
  const date = new Date(tileYear, tileMonth - 1, 1);
  return {
    key,
    label: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    year,
    count: bucket.length,
    dots: bucket.slice(0, MAX_DOTS).map(dotFor),
    isPast,
  };
}

function dotFor(show: Show): MonthDot {
  const status = getEntryStatus(show).status;
  switch (status) {
    case 'closing_soon':
      return 'closing';
    case 'accepting':
    case 'submitted':
      return 'open';
    case 'not_yet_open':
    case 'closed':
    case 'cancelled':
    case 'setup_incomplete':
    case 'window_unknown':
      return 'muted';
    default:
      return unknownDot(status);
  }
}

function unknownDot(status: never): MonthDot {
  void status;
  return 'muted';
}

/** Whether the show has not ended before `startOfToday` (local calendar). */
export function isUpcomingShow(show: Show, startOfToday: Date): boolean {
  const end = show.endDate || show.startDate;
  const [y, m, d] = end.split('T')[0].split('-').map(Number);
  if (![y, m, d].every(Number.isFinite)) return false;
  return new Date(y, m - 1, d) >= startOfToday;
}

/**
 * Build the scrubber tiles: an All tile followed by one tile per month
 * from `MONTHS_BACK` months before `now` through `MONTHS_AHEAD` months after.
 * Shows outside that window are counted on no tile unless that month is the
 * selected URL value (the All tile still counts upcoming ones); a show with no
 * parseable start date is skipped.
 */
export function buildMonthTiles(
  shows: Show[],
  now: Date = new Date(),
  selectedKey?: string,
  /** What the All tile counts: upcoming shows, or every show given (the Managing tab). */
  allScope: MonthAllScope = 'upcoming'
): MonthTile[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentKey = keyFor(now.getFullYear(), now.getMonth());
  const sorted = [...shows].sort((a, b) => a.startDate.localeCompare(b.startDate));

  const byMonth = new Map<string, Show[]>();
  for (const show of sorted) {
    const key = monthKeyOf(show.startDate);
    if (!key) continue;
    const bucket = byMonth.get(key) ?? [];
    bucket.push(show);
    byMonth.set(key, bucket);
  }

  const inAll =
    allScope === 'all' ? sorted : sorted.filter(show => isUpcomingShow(show, startOfToday));
  const tiles: MonthTile[] = [
    {
      key: ALL_MONTHS_KEY,
      label: 'ALL',
      year: null,
      count: inAll.length,
      dots: inAll.slice(0, MAX_DOTS).map(dotFor),
      isPast: false,
    },
  ];

  let previousYear: number | null = null;
  for (let offset = -MONTHS_BACK; offset <= MONTHS_AHEAD; offset += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const key = keyFor(date.getFullYear(), date.getMonth());
    const bucket = byMonth.get(key) ?? [];
    const year = date.getFullYear();
    tiles.push(monthTile(key, bucket, key < currentKey, year !== previousYear ? year : null));
    previousYear = year;
  }

  // A bookmarked month can outlive the rolling strip. Keep that valid URL
  // honest by rendering its selected tile at the nearest edge, so the user
  // still has a visible selection and a keyboard entry point to recover from.
  if (isMonthKey(selectedKey) && !tiles.some(tile => tile.key === selectedKey)) {
    const selectedYear = Number(selectedKey.slice(0, 4));
    const selectedBeforeWindow = selectedKey < tiles[1].key;
    const adjacentTile = selectedBeforeWindow ? tiles[1] : tiles[tiles.length - 1];
    const displayYear =
      adjacentTile && Number(adjacentTile.key.slice(0, 4)) === selectedYear ? null : selectedYear;
    const selectedTile = monthTile(
      selectedKey,
      byMonth.get(selectedKey) ?? [],
      selectedKey < currentKey,
      displayYear
    );
    if (selectedBeforeWindow) {
      tiles.splice(1, 0, selectedTile);
    } else {
      tiles.push(selectedTile);
    }
  }

  return tiles;
}
