/**
 * ringsideShowDetails — the one-line "where / when" under a show name on the
 * Ringside home (MYK9-2994). Built from the show's separate city, state, venue
 * and date fields, never a parsed address. When several shows are live, the
 * place line is what keeps someone from stepping into the wrong one.
 */

import { formatDateRange } from '@/utils/date-format';
import type { RingsideShowRef } from './ringsideEntryResolver';

type PlaceFields = Pick<RingsideShowRef, 'venueName' | 'city' | 'state'>;
type DateFields = Pick<RingsideShowRef, 'startDate' | 'endDate'>;

function clean(value: string | null | undefined): string {
  return value?.trim() ?? '';
}

/** "Tulsa, OK · Expo Square"; missing parts are skipped; '' when none are known. */
export function formatShowPlace({ venueName, city, state }: PlaceFields): string {
  const cityState = [clean(city), clean(state)].filter(Boolean).join(', ');
  return [cityState, clean(venueName)].filter(Boolean).join(' · ');
}

/** "June 14–15" (no year), or '' when the show has no start date. */
export function formatShowDates({ startDate, endDate }: DateFields): string {
  const start = clean(startDate);
  if (!start) return '';
  return formatDateRange(start, clean(endDate) || start, 'long', false);
}

/** Live rows: place only. Upcoming rows: dates, then place. '' when nothing is known. */
export function ringsideShowDetailLine(show: RingsideShowRef): string {
  const place = formatShowPlace(show);
  if (show.phase === 'live') return place;
  return [formatShowDates(show), place].filter(Boolean).join(' · ');
}
