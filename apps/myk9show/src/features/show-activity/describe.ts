import type { ShowActivityKind, ShowActivityRow } from './types';

/** The groups the report's filter offers; `all` is every kind. */
export const ACTIVITY_FILTERS = [
  { value: 'all', label: 'Everything', kinds: null },
  { value: 'entries', label: 'Entry changes', kinds: ['status_change'] },
  { value: 'scores', label: 'Scores', kinds: ['score_change'] },
  {
    value: 'results',
    label: 'Results and sign-offs',
    kinds: ['results_released', 'judge_signed_off', 'registry_sent', 'registry_withdrawn'],
  },
  { value: 'money', label: 'Payments', kinds: ['payment'] },
  { value: 'incidents', label: 'Incidents', kinds: ['incident'] },
  { value: 'emails', label: 'Emails', kinds: ['email'] },
  { value: 'show', label: 'Close and reopen', kinds: ['show_closed', 'show_reopened'] },
] as const satisfies ReadonlyArray<{
  value: string;
  label: string;
  kinds: readonly ShowActivityKind[] | null;
}>;

export type ActivityFilterValue = (typeof ACTIVITY_FILTERS)[number]['value'];

export function filterActivity(
  rows: readonly ShowActivityRow[],
  filter: string
): ShowActivityRow[] {
  const group = ACTIVITY_FILTERS.find(f => f.value === filter);
  if (!group || group.kinds === null) return [...rows];
  const kinds = new Set<string>(group.kinds);
  return rows.filter(row => kinds.has(row.kind));
}

function words(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  const spaced = text.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase() : '';
}

const SCORE_FIELD_LABELS: Record<string, string> = {
  final_placement: 'placement',
  is_scored: 'scored',
  result_status: 'result',
  search_time_seconds: 'time',
  total_faults: 'faults',
  disqualification_reason: 'reason',
  run_order: 'run order',
};

function scoreFieldLabel(field: string): string {
  return SCORE_FIELD_LABELS[field] ?? field.replace(/_/g, ' ');
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function dogIn(row: ShowActivityRow): string {
  if (row.dogName && row.className) return `${row.dogName} in ${row.className}`;
  return row.dogName ?? row.className ?? 'an entry';
}

function describePayment(row: ShowActivityRow): string {
  const d = row.detail;
  const amount = typeof d.amount === 'number' ? d.amount : Number(d.amount);
  const money = Number.isFinite(amount) ? `$${Math.abs(amount).toFixed(2)}` : 'An amount';
  const paymentKind = str(d.payment_kind);
  const method = str(d.method);
  const who = row.dogName ? ` for ${row.dogName}` : '';
  // A reset to Payment Due writes a reversal of either sign: it undoes a record, it moves no cash.
  if (paymentKind === 'reversal') {
    return `${money} ${method ? `${method} ` : ''}payment record reversed${who}`;
  }
  const refund = paymentKind === 'refund' || amount < 0;
  return `${money} ${refund ? 'refunded' : 'received'}${method ? ` by ${method}` : ''}${who}`;
}

function describeEmail(row: ShowActivityRow): string {
  const d = row.detail;
  const type = words(d.email_type) || 'Email';
  const to = str(d.recipient);
  const status = words(d.status);
  return `${type}${/email$/i.test(type) ? '' : ' email'}${to ? ` to ${to}` : ''}${status ? ` (${status.toLowerCase()})` : ''}`;
}

/** One plain sentence for a line, without who and when (those print beside it). */
export function describeActivity(row: ShowActivityRow): string {
  const d = row.detail;
  switch (row.kind) {
    case 'status_change': {
      const from = words(d.previous);
      const to = words(d.new) || 'a new status';
      const reason = str(d.reason).trim();
      return `${row.dogName ?? 'An entry'}${row.className ? ` in ${row.className}` : ''}: ${
        from ? `${from} to ${to}` : to
      }${reason ? ` (${reason})` : ''}`;
    }
    case 'score_change': {
      const fields = Array.isArray(d.fields) ? d.fields.map(f => scoreFieldLabel(String(f))) : [];
      return `Score changed for ${dogIn(row)}${fields.length ? `: ${fields.join(', ')}` : ''}`;
    }
    case 'results_released':
      return `${row.className ?? 'A class'} results released`;
    case 'judge_signed_off':
      return `${row.className ?? 'A class'} initialled by the judge`;
    case 'registry_sent':
      return `Results file sent to ${str(d.organization) || 'the registry'}`;
    case 'registry_withdrawn': {
      const reason = str(d.reason).trim();
      return `Results file withdrawn from ${str(d.organization) || 'the registry'}${
        reason ? ` (${reason})` : ''
      }`;
    }
    case 'payment':
      return describePayment(row);
    case 'incident': {
      const summary = str(d.summary).trim();
      return `Incident (${words(d.incident_type) || 'other'}): ${summary || 'no summary'}${
        row.dogName ? `, ${row.dogName}` : ''
      }`;
    }
    case 'email':
      return describeEmail(row);
    case 'show_closed':
      return 'Show closed';
    case 'show_reopened': {
      const reason = str(d.reason).trim();
      return `Show reopened${reason ? `: ${reason}` : ''}`;
    }
  }
}

const SCORE_TIER_LABELS: Record<string, string> = {
  system: 'System',
  passcode_judge: 'Judge (passcode device)',
  passcode_admin: 'Admin (passcode device)',
  passcode_steward: 'Steward (passcode device)',
};

/** The Who cell: the recorded name, else a plain label for why none was recorded. */
export function describeActor(row: ShowActivityRow): string {
  if (row.actorName) return row.actorName;
  switch (row.kind) {
    case 'score_change':
      return SCORE_TIER_LABELS[str(row.detail.tier)] ?? 'Not recorded';
    default:
      return 'Not recorded';
  }
}

export interface ActivityDay {
  /** `YYYY-MM-DD` in the show's time zone. */
  day: string;
  rows: ShowActivityRow[];
}

export function dayInZone(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function timeInZone(iso: string, timeZone: string): string {
  const instant = new Date(iso);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  // A calendar day, not an instant: built at UTC midnight and read back in UTC.
  const calendarDay = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(calendarDay);
}

/** Newest day first, newest line first inside each day (the server's order is kept). */
export function groupByDay(rows: readonly ShowActivityRow[], timeZone: string): ActivityDay[] {
  const days: ActivityDay[] = [];
  for (const row of rows) {
    const day = dayInZone(row.occurredAt, timeZone);
    const last = days[days.length - 1];
    if (last && last.day === day) last.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return days;
}

/**
 * MYK9-3253: the search box matches what a person reads on the line (what happened, who, the dog,
 * the class), never a field the line does not show. Case and extra spaces are ignored.
 */
export function matchesActivitySearch(row: ShowActivityRow, search: string): boolean {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [describeActivity(row), describeActor(row), row.dogName, row.className]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return terms.every(term => haystack.includes(term));
}

/** The kind filter, then the search, in that order (what the table and the printout both show). */
export function visibleActivity(
  rows: readonly ShowActivityRow[],
  filter: string,
  search: string
): ShowActivityRow[] {
  return filterActivity(rows, filter).filter(row => matchesActivitySearch(row, search));
}

/** Formats "Jan 20, 3:12 PM" in the show's time zone; build once, use for every line. */
export function dateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Jan 20, 3:12 PM" in the show's time zone. */
export function dateTimeInZone(iso: string, timeZone: string): string {
  return dateTimeFormatter(timeZone).format(new Date(iso));
}

/** "CT" for America/Chicago; the zone's own name when the browser has no short form. */
export function zoneLabel(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortGeneric' })
      .formatToParts(new Date())
      .find(p => p.type === 'timeZoneName')?.value;
    if (part) return part;
  } catch {
    // An unknown zone or an older browser: fall through to the plain name.
  }
  return timeZone.replace(/_/g, ' ');
}
