import { useEffect, useMemo, useRef, useState } from 'react';
import { getCalendarDayParts } from '@/features/_shared/landing/calendarDate';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';

/**
 * The UTC instant at which `Y-M-D 23:59:59` occurs in `timeZone` — computed
 * without a date library via the standard "format, then re-interpret,
 * measure the offset, correct once" trick. IANA offsets are constant across
 * a single instant, so one correction is exact (the only failure mode would
 * be a DST transition landing on this exact second, which no show's close
 * time does in practice).
 */
function endOfDayInTimeZone(year: number, month: number, day: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, 23, 59, 59);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  const observed = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  const target = Date.UTC(year, month - 1, day, 23, 59, 59);
  return new Date(guess + (target - observed) + 999);
}

/**
 * `entry_close_date` names a calendar DAY in the SHOW's timezone, not an
 * instant. Parsing it with `new Date()` (UTC midnight) or the viewer's local
 * end-of-day both misreport "closed" by hours for a viewer in a different zone
 * than the show. Resolve day-valued targets as open through end-of-day in
 * `timeZone`, matching the inclusive "Closes Today!" convention in
 * `utils/entryStatusUtils.ts`. A value carrying a real time component is a real
 * instant and is used as-is.
 *
 * The normalization is NOT optional. `shows.entry_close_date` is `timestamptz`
 * (migration 035 converted it from DATE), so PostgREST serializes it as
 * `2026-09-01T00:00:00+00:00` and `showMappers` passes that through raw — which
 * never matched a bare `YYYY-MM-DD` test. The end-of-day branch below was
 * therefore DEAD CODE for the only column that calls it, and every public
 * landing flipped to "Entries Closed" at UTC midnight: 8pm the previous evening
 * in New York, 5pm in Los Angeles, ~28 hours early. Meanwhile the logged-in
 * exhibitor view, which normalizes via `toLocalDate`, still said entries were
 * open — the same show, two surfaces, a day apart.
 *
 * The rule itself lives in `_shared/landing/calendarDate`, which the eight
 * styled landings also use -- a hand-copy here would be the same shape as the
 * bug being fixed (heritage's rule, copied into monogram, both going stale).
 *
 * MYK9-2686: with `closeTime` (the show's stored `entry_close_time`) a day-valued target is the
 * closing MOMENT, the same instant the server refuses from (close day + close time in the show's
 * zone, plus a minute; `features/_shared/entryWindowMoment`). Without it the old end-of-day rule
 * stands for callers that hold only a day.
 */
function resolveTargetInstant(
  targetIso: string,
  timeZone: string,
  closeTime?: string | null
): Date {
  const parts = getCalendarDayParts(targetIso);
  if (parts && closeTime) {
    const closesAt = resolveEntryWindow(
      { entryCloseDate: targetIso, entryCloseTime: closeTime },
      timeZone
    ).closesAt;
    if (closesAt) return closesAt;
  }
  if (parts) {
    return endOfDayInTimeZone(parts.year, parts.month, parts.day, timeZone);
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
 * RAF-driven countdown to a target ISO date string (in a given IANA timezone).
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
  // The deadline is resolved once per (date, time, zone): resolving it builds three
  // Intl.DateTimeFormat instances, which every animation frame must not repeat.
  const targetMs = useMemo(
    () => (targetIso ? resolveTargetInstant(targetIso, timezone, closeTime).getTime() : null),
    [targetIso, timezone, closeTime]
  );
  const compute = (): CountdownValue => {
    if (targetMs === null)
      return { days: 0, hours: 0, minutes: 0, seconds: 0, closed: false, hasTarget: false };
    const diff = targetMs - Date.now();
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
  }, [targetMs]); // eslint-disable-line react-hooks/exhaustive-deps

  return value;
}
