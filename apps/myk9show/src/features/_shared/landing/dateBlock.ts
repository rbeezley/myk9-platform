/** The hero's large date: one day, days in one month, or a span across months or years. */

export interface DateBlock {
  /** Spans two months: `top` and `middle` are the first and last day, joined by "to". */
  cross: boolean;
  top: string;
  middle: string;
  bottom: string;
}

/** Calendar parts of a stored day, read without a time zone so the day never shifts. */
function parts(value: string | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  const name = (style: 'long' | 'short') =>
    date.toLocaleString('en-US', { month: style, timeZone: 'UTC' });
  return { year, month, day, long: name('long'), short: name('short') };
}

export function buildDateBlock(start: string | null, end: string | null): DateBlock | null {
  const first = parts(start);
  if (!first) return null;
  const last = parts(end) ?? first;

  if (first.year === last.year && first.month === last.month) {
    const spread = last.day - first.day;
    const middle =
      spread === 0
        ? `${first.day}`
        : spread === 1
          ? `${first.day} & ${last.day}`
          : `${first.day}\u2013${last.day}`;
    return { cross: false, top: first.long, middle, bottom: `${first.year}` };
  }

  return {
    cross: true,
    top: `${first.short} ${first.day}`,
    middle: `${last.short} ${last.day}`,
    bottom:
      first.year === last.year
        ? `${first.year}`
        : `${first.year}\u2013${String(last.year).slice(-2)}`,
  };
}
