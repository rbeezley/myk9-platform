/** MYK9-3369: the few lines the Poster and Magazine covers set large, read from the premium facts. */
import type { CoverContext } from './coverContext';
import { pdfCanDraw } from '../../coverImageDataUrl';

export interface CoverFact {
  label: string;
  value: string;
}

/**
 * The entry price as the cover states it: the show's pre-entry fee, plus whatever makes that
 * less than the whole story (another day-of price, classes with their own fee).
 */
function entryLine({ fees, trials }: CoverContext['facts']): string {
  const { preEntry, dayOf } = fees;
  if (preEntry === null || preEntry <= 0) return '';
  const hasDayOf = dayOf !== null && dayOf > 0 && dayOf !== preEntry;
  const classesDiffer = trials.some(trial => trial.classFees);
  if (!hasDayOf && !classesDiffer) return `$${preEntry} per dog, per class`;
  return [
    `$${preEntry} pre-entry`,
    hasDayOf ? `$${dayOf} day of show` : '',
    classesDiffer ? 'some classes differ' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Rows with nothing to say are left out, never printed as "TBD". */
export function coverFactRows({ facts }: CoverContext): CoverFact[] {
  return [
    { label: 'Dates', value: facts.dateRange },
    { label: 'Place', value: facts.venue },
    { label: 'Entry', value: entryLine(facts) },
    { label: 'Closes', value: facts.entry.closes ?? '' },
    { label: 'Enter', value: 'Online via myK9Show' },
  ].filter(row => row.value);
}

export function trialCountLabel({ facts }: CoverContext): string {
  const n = facts.trials.length;
  return n === 0 ? '' : `${n} ${n === 1 ? 'trial' : 'trials'}`;
}

/** Elements in the order the trials list them, and every level offered. */
export function offeredNames({ data }: Pick<CoverContext, 'data'>) {
  const classes = data.trials.flatMap(trial => trial.classes);
  const unique = (values: string[]) => [...new Set(values.map(v => v.trim()).filter(Boolean))];
  return {
    elements: unique(classes.map(cls => cls.element)),
    levels: unique(classes.map(cls => cls.level)),
  };
}

/** An embedded PNG or JPEG is the only logo a PDF can be sure to draw. */
export function coverLogo({ data }: Pick<CoverContext, 'data'>): string | null {
  const url = data.club?.logoUrl ?? '';
  return /^data:image\/(png|jpe?g);/i.test(url) ? url : null;
}

/**
 * The club's cover photo, when the PDF can draw it. It decodes PNG and JPEG only, so WebP
 * content gets the cover's own artwork rather than an empty panel. Only a data URL says what
 * it holds: uploads are stored as `cover.webp` whatever their format, so a name proves nothing.
 */
export function coverPhoto({ data }: CoverContext): string | null {
  const url = data.supplemental.coverImageUrl?.trim() ?? '';
  if (url.startsWith('data:')) return pdfCanDraw(url) ? url : null;
  return url || null;
}

/** The title's size, shrunk so the longest word of the show name never breaks or runs off. */
export function coverTitleSize(name: string, max: number, columnWidth: number): number {
  const longest = Math.max(1, ...name.split(/\s+/).map(word => word.length));
  return Math.min(max, Math.floor(columnWidth / (longest * 0.72)));
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface CoverDateBlock {
  month: string;
  days: string;
  year: string;
}

/**
 * "February / 5 & 6 / 2027" for a show inside one month; null otherwise, and the cover prints the
 * whole date range instead. Reads the calendar day as stored, with no time zone conversion.
 */
export function coverDateBlock(start?: string | null, end?: string | null): CoverDateBlock | null {
  const parse = (value?: string | null) => /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  const first = parse(start);
  const last = parse(end) ?? first;
  if (!first || !last || first[1] !== last[1] || first[2] !== last[2]) return null;
  const [from, to] = [Number(first[3]), Number(last[3])];
  const month = MONTHS[Number(first[2]) - 1];
  if (!month || to < from) return null;
  const days = from === to ? `${from}` : to === from + 1 ? `${from} & ${to}` : `${from}–${to}`;
  return { month, days, year: first[1]! };
}
