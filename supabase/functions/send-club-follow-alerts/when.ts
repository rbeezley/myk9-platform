// The "when and where" line of the follow alert (MYK9-3566), e.g.
// "Saturday, January 30, 2027 · Wichita, KS".

/** The show columns a place is read from. */
export interface ShowPlaceFields {
  location?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
}

const STATE_CODES: Record<string, string> = Object.fromEntries(
  (
    'alabama:AL alaska:AK arizona:AZ arkansas:AR california:CA colorado:CO connecticut:CT ' +
    'delaware:DE district_of_columbia:DC florida:FL georgia:GA hawaii:HI idaho:ID illinois:IL ' +
    'indiana:IN iowa:IA kansas:KS kentucky:KY louisiana:LA maine:ME maryland:MD massachusetts:MA ' +
    'michigan:MI minnesota:MN mississippi:MS missouri:MO montana:MT nebraska:NE nevada:NV ' +
    'new_hampshire:NH new_jersey:NJ new_mexico:NM new_york:NY north_carolina:NC north_dakota:ND ' +
    'ohio:OH oklahoma:OK oregon:OR pennsylvania:PA rhode_island:RI south_carolina:SC ' +
    'south_dakota:SD tennessee:TN texas:TX utah:UT vermont:VT virginia:VA washington:WA ' +
    'west_virginia:WV wisconsin:WI wyoming:WY'
  )
    .split(' ')
    .map(pair => {
      const [name = '', code = ''] = pair.split(':');
      return [name.replace(/_/g, ' '), code];
    })
);
const CODES = new Set(Object.values(STATE_CODES));

function stateCode(value: string): string | null {
  const name = value.trim().replace(/\./g, '').replace(/\s+/g, ' ');
  if (CODES.has(name.toUpperCase())) return name.toUpperCase();
  return STATE_CODES[name.toLowerCase()] ?? null;
}

/** "City, ST" from the end of a typed address, or null when it does not plainly end that way. */
function placeFromAddress(address: string): string | null {
  const parts = address
    .split(/[,\n]/)
    .map(part => part.trim())
    .filter(Boolean);
  while (/^(usa|u\.s\.a\.|us|united states|\d{5}(-\d{4})?)$/i.test(parts.at(-1) ?? '')) parts.pop();
  const code = stateCode((parts.at(-1) ?? '').replace(/\s*\d{5}(-\d{4})?$/, ''));
  const city = parts.at(-2);
  // A part with a number in it is a street, not a town.
  return code && city && !/\d/.test(city) ? `${city}, ${code}` : null;
}

/**
 * The show's town and state, or null. The show wizard saves only the typed `location`, so that wins
 * whenever it is set (the separate columns can be stale then); an address that names no town prints
 * no place rather than a guess.
 */
export function showPlace(show: ShowPlaceFields): string | null {
  const typed = show.location?.trim();
  if (typed) return placeFromAddress(typed);
  const city = show.city?.trim();
  const state = show.state?.trim();
  const parts = [city, state ? (stateCode(state) ?? state) : null].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** The stored calendar day, read as UTC so no time zone can move it. Null when it is not a date. */
function calendarDay(value: string | null | undefined): Date | null {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(value ?? '')?.[0];
  if (!day) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "Saturday, January 30, 2027", or "Saturday, January 30 to Sunday, January 31, 2027". */
export function formatShowDates(
  startDate: string | null | undefined,
  endDate: string | null | undefined
): string | null {
  const start = calendarDay(startDate) ?? calendarDay(endDate);
  if (!start) return null;
  const end = calendarDay(endDate) ?? start;
  const full = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (end.getTime() <= start.getTime()) return full.format(start);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const first = sameYear
    ? new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(start)
    : full.format(start);
  return `${first} to ${full.format(end)}`;
}

/** The line under the show name: dates, then the place when there is one; '' with neither. */
export function whenAndWhere(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  place: string | null | undefined
): string {
  return [formatShowDates(startDate, endDate), place].filter(Boolean).join(' · ');
}
