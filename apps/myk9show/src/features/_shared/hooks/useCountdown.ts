import { useEffect, useRef, useState } from 'react';
import { getCalendarDayParts } from '@/features/_shared/landing/calendarDate';
import { getEntryWindowMoments } from '@/features/_shared/entryWindowMoment';

/**
 * `entry_close_date` names a calendar DAY in the SHOW's timezone, not an instant, and the
 * show also stores a closing clock time (MYK9-2686). The target is the last millisecond entries
 * are accepted: the closing moment from `getEntryWindowMoments` (day plus time in the zone, plus
 * one minute, as the server computes it) less 1 ms. For the 00:00 / 23:59 defaults that is the
 * old end-of-day target, 23:59:59.999, so a show without times counts down exactly as before.
 * Parsing the day with `new Date()` (UTC midnight) or the viewer's local end-of-day both
 * misreport "closed" by hours for a viewer in a different zone than the show.
 *
 * The normalization is NOT optional. `shows.entry_close_date` is `timestamptz` (migration 035
 * converted it from DATE), so PostgREST serializes it as `2026-09-01T00:00:00+00:00`; the day
 * test must match that midnight-UTC form too, or every public landing flips to "Entries Closed"
 * at UTC midnight, hours early. The rule lives in `_shared/landing/calendarDate`, which the
 * eight styled landings also use. A value carrying a real time component is a real instant and
 * is used as-is.
 */
function resolveTargetInstant(
  targetIso: string,
  timeZone: string,
  closeTime?: string | null
): Date {
  const parts = getCalendarDayParts(targetIso);
  if (parts) {
    const { closesAt } = getEntryWindowMoments(
      { entryCloseDate: targetIso, entryCloseTime: closeTime },
      timeZone
    );
    if (closesAt) return new Date(closesAt.getTime() - 1);
  }
  return new Date(targetIso);
}

export function isCountdownTargetClosed(
  targetIso: string | null,
  timeZone: string,
  nowMs: number = Date.now(),
  closeTime?: string | null
): boolean {
  if (!targetIso) return false;
  return resolveTargetInstant(targetIso, timeZone, closeTime).getTime() - nowMs <= 0;
}

export interface CountdownValue {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  closed: boolean;
  /** false when targetIso is null — distinguishes "no date set" from "counting down" */
  hasTarget: boolean;
}

/**
 * RAF-driven countdown to the closing moment: a closing DAY (ISO date string), the show's closing
 * clock time (`HH:MM[:SS]`, default 23:59) and an IANA timezone.
 *
 * Updates at most once per second by comparing the previous digit set —
 * avoids redundant re-renders on every animation frame. Returns `closed: true`
 * once the target date has passed, `hasTarget: false` when no date is provided.
 *
 * Shared across premium landing pages — heritage, monogram, banner, etc. all
 * surface "entries close in X days" countdowns.
 */
export function useCountdown(
  targetIso: string | null,
  timezone: string,
  closeTime?: string | null
): CountdownValue {
  const compute = (): CountdownValue => {
    if (!targetIso)
      return { days: 0, hours: 0, minutes: 0, seconds: 0, closed: false, hasTarget: false };
    const diff = resolveTargetInstant(targetIso, timezone, closeTime).getTime() - Date.now();
    if (diff <= 0)
      return { days: 0, hours: 0, minutes: 0, seconds: 0, closed: true, hasTarget: true };
    const totalSeconds = Math.floor(diff / 1000);
    return {
      days: Math.floor(totalSeconds / 86400),
      hours: Math.floor((totalSeconds % 86400) / 3600),
      minutes: Math.floor((totalSeconds % 3600) / 60),
      seconds: totalSeconds % 60,
      closed: false,
      hasTarget: true,
    };
  };

  const [value, setValue] = useState<CountdownValue>(compute);
  const rafRef = useRef<number | null>(null);
  const prevSecondsRef = useRef<number>(-1);
  const prevClosedRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (!targetIso) return;
    prevSecondsRef.current = -1;
    prevClosedRef.current = null;

    const tick = () => {
      const next = compute();
      if (next.seconds !== prevSecondsRef.current || next.closed !== prevClosedRef.current) {
        prevSecondsRef.current = next.seconds;
        prevClosedRef.current = next.closed;
        setValue(next);
      }
      if (!next.closed) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [targetIso, timezone, closeTime]); // eslint-disable-line react-hooks/exhaustive-deps

  return value;
}

/**
 * `useCountdown` to the show's closing moment, read from a landing's `entryWindow` (MYK9-2686):
 * the window's own zone and closing clock time. A landing built without an `entryWindow`
 * falls back to its display `timezone` and the 23:59 default, which is the old end-of-day rule.
 */
export function useEntryCloseCountdown(
  entryCloseDate: string | null,
  timezone: string,
  entryWindow?: { timeZone: string; closeTime: string | null } | undefined
): CountdownValue {
  return useCountdown(entryCloseDate, entryWindow?.timeZone ?? timezone, entryWindow?.closeTime);
}
