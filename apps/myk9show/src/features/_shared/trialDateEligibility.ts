/**
 * Shared "is this trial today" predicate (MYK9-825/826).
 *
 * Show Desk's People-at-show roster (`peopleRoster.ts`'s `checkInEligibility`)
 * and its "Check in N entries" pending signal (`showDeskPendingSignals.ts`)
 * both need to know whether a class's trial date is the secretary's current
 * day before treating an entry as actionable at the gate. Two independent
 * copies of this rule previously drifted: the signal counted every
 * not-yet-checked-in entry regardless of trial date, while the roster's own
 * eligibility check (which decides whether "Check in" actually renders)
 * already excluded future trials. Both now call this one function.
 */
export function formatDateInTimezone(timezone: string | null | undefined, date: Date): string {
  try {
    const parts = dateFormatterFor(timezone).formatToParts(date);
    const year = parts.find(part => part.type === 'year')?.value;
    const month = parts.find(part => part.type === 'month')?.value;
    const day = parts.find(part => part.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    return formatDateInTimezone(null, date);
  }

  return date.toISOString().slice(0, 10);
}

/**
 * Building an Intl.DateTimeFormat is the expensive part and a show asks this once per entry
 * (MYK9-3254: about 0.7 s on 517 entries), so one formatter per zone is kept.
 */
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatterFor(timezone: string | null | undefined): Intl.DateTimeFormat {
  const key = timezone ?? '';
  const cached = dateFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(timezone ? { timeZone: timezone } : {}),
  });
  dateFormatters.set(key, formatter);
  return formatter;
}

/**
 * `currentDate: null | undefined` means no "today" reference is available —
 * callers without one (e.g. a test fixture, or a caller that never wires a
 * clock) skip the date gate entirely rather than reject on it.
 */
export function isTrialDateToday(
  trialDate: string | null | undefined,
  timezone: string | null | undefined,
  currentDate: Date | null | undefined
): boolean {
  if (!currentDate) return true;
  if (!trialDate) return false;
  return trialDate === formatDateInTimezone(timezone, currentDate);
}

/**
 * A trial's calendar day for a row on another day, e.g. "Sun Dec 7" (MYK9-1765). `trialDate` is a
 * plain `YYYY-MM-DD` day with no time, so it is formatted in UTC: no timezone shifts it.
 */
export function formatTrialDayLabel(trialDate: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trialDate ?? '');
  if (!match) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).formatToParts(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
  const pick = (type: string) => parts.find(part => part.type === type)?.value;
  const label = [pick('weekday'), pick('month'), pick('day')].filter(Boolean).join(' ');
  return label || null;
}
