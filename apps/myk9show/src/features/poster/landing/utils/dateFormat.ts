import { resolveDisplayDate } from '@/features/_shared/landing/calendarDate';
/**
 * Date formatting helpers for Poster surfaces. Mirrors the Banner /
 * Monogram / Heritage helpers — kept as a sibling rather than imported
 * across feature boundaries so the Poster feature stays self-contained.
 *
 * Poster also exposes an UPPERCASE-month variant (`monthDayUpper`) for
 * mono-strip and section labels where the design calls for "JUN 12—14".
 */

export function formatDateInTimezone(
  iso: string,
  timezone: string,
  format: 'short' | 'long' | 'time' | 'monthDay' | 'monthDayUpper'
): string {
  try {
    // A show date names a calendar DAY (stored as midnight-UTC timestamptz).
    // Converting it through a timezone rolls it back a day west of UTC; only a
    // genuine instant gets the zone applied. See _shared/landing/calendarDate.
    const { date, isCalendarDay } = resolveDisplayDate(iso);
    if (isNaN(date.getTime())) return '';
    const opts: Intl.DateTimeFormatOptions = isCalendarDay ? {} : { timeZone: timezone };
    if (format === 'short') {
      return date.toLocaleDateString('en-US', {
        ...opts,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
    if (format === 'long') {
      return date.toLocaleDateString('en-US', {
        ...opts,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
    }
    if (format === 'time') {
      // A calendar date has no time-of-day. Without this the resolver's
      // local-midnight Date renders "12:00 AM" labelled with the VIEWER's zone
      // -- a fabricated deadline that also contradicts the countdown beside it.
      // heritage and monogram already guarded this; these five did not.
      if (isCalendarDay) return '';
      return date.toLocaleTimeString('en-US', {
        ...opts,
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      });
    }
    if (format === 'monthDay') {
      return date.toLocaleDateString('en-US', { ...opts, month: 'short', day: 'numeric' });
    }
    if (format === 'monthDayUpper') {
      return date
        .toLocaleDateString('en-US', { ...opts, month: 'short', day: 'numeric' })
        .toUpperCase();
    }
    return '';
  } catch {
    return iso;
  }
}

/** Pad a trial number as zero-padded 2-digit "01", "02", … */
export function padTrialNumber(n: number | string): string {
  const num = typeof n === 'number' ? n : parseInt(String(n), 10);
  if (isNaN(num)) return String(n);
  return num.toString().padStart(2, '0');
}
