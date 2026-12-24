/** MYK9-3402: the newspaper summary under the Gazette headline, written from the show's own data. */

const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export interface GazetteLeadFacts {
  trialCount: number;
  /** "AKC Scent Work". */
  sport: string;
  city?: string | null | undefined;
  /** Stored calendar days; read without a time zone so the day never shifts. */
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  elements: readonly string[];
  /** "Novice to Master", or ''. */
  levelSpan?: string | undefined;
}

function calendarDay(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : null;
}

const part = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** "February 5–6, 2027", or both ends in full when the show crosses a month or a year. */
export function gazetteDateRange(start?: string | null, end?: string | null): string {
  const first = calendarDay(start);
  if (!first) return '';
  const last = calendarDay(end) ?? first;
  const long = (date: Date) => part(date, { month: 'long', day: 'numeric', year: 'numeric' });
  if (+first === +last) return long(first);
  if (first.getUTCFullYear() !== last.getUTCFullYear()) return `${long(first)} – ${long(last)}`;
  const month = (date: Date) => part(date, { month: 'long', day: 'numeric' });
  if (first.getUTCMonth() !== last.getUTCMonth()) {
    return `${month(first)} – ${month(last)}, ${last.getUTCFullYear()}`;
  }
  return `${month(first)}–${last.getUTCDate()}, ${last.getUTCFullYear()}`;
}

/** "Friday", "Friday and Saturday" or "Friday through Sunday". */
export function gazetteWeekdays(start?: string | null, end?: string | null): string {
  const first = calendarDay(start);
  if (!first) return '';
  const last = calendarDay(end) ?? first;
  const name = (date: Date) => part(date, { weekday: 'long' });
  const days = Math.round((+last - +first) / 86_400_000);
  if (days <= 0) return name(first);
  return `${name(first)} ${days === 1 ? 'and' : 'through'} ${name(last)}`;
}

function sentenceList(items: readonly string[]): string {
  return items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function classClause(elements: readonly string[], levelSpan: string | undefined, comma: boolean) {
  if (!elements.length) return '';
  const span = levelSpan ? ` from ${levelSpan}` : '';
  return `${comma ? ',' : ''} with ${sentenceList(elements)} classes${span}`;
}

/** The date as a short headline with its weekdays under it: "Feb 5–6" / "Friday and Saturday, 2027". */
export function gazetteShortDates(start?: string | null, end?: string | null) {
  const first = calendarDay(start);
  if (!first) return null;
  const last = calendarDay(end) ?? first;
  const short = (date: Date) => part(date, { month: 'short', day: 'numeric' });
  let value = short(first);
  if (+first !== +last) {
    value =
      first.getUTCMonth() === last.getUTCMonth() && first.getUTCFullYear() === last.getUTCFullYear()
        ? `${value}–${last.getUTCDate()}`
        : `${value} – ${short(last)}`;
  }
  const years =
    first.getUTCFullYear() === last.getUTCFullYear()
      ? `${first.getUTCFullYear()}`
      : `${first.getUTCFullYear()}–${last.getUTCFullYear()}`;
  return { value, detail: `${gazetteWeekdays(start, end)}, ${years}` };
}

/** '' when the show has no trials yet: nothing is invented. */
export function gazetteLead(facts: GazetteLeadFacts): string {
  const { trialCount, sport, city, startDate, endDate, elements, levelSpan } = facts;
  if (trialCount < 1) return '';
  const count = COUNT_WORDS[trialCount] ?? String(trialCount);
  const subject = `${count} ${sport} ${trialCount === 1 ? 'trial comes' : 'trials come'}`;
  const town = city?.trim() ? ` to ${city.trim()}` : '';
  const range = gazetteDateRange(startDate, endDate);
  const days = range ? `${gazetteWeekdays(startDate, endDate)}, ${range}` : '';
  // Without a town the trials "run" their days rather than "come on" them.
  const when = days ? (town ? ` on ${days}` : ` ${days}`) : '';
  if (when && !town) {
    const verb = trialCount === 1 ? 'trial runs' : 'trials run';
    return `${count} ${sport} ${verb}${when}${classClause(elements, levelSpan, true)}.`;
  }
  // With no town or date the sentence still needs a verb that stands alone.
  const head = town || when ? `${subject}${town}${when}` : subject.replace(/ comes?$/, ' on offer');
  return `${head}${classClause(elements, levelSpan, when !== '')}.`;
}
