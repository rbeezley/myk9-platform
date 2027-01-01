/**
 * MYK9-3040: what `extract-premium` returns for an uploaded premium. Pure, shared with the app.
 *
 * Every string is model output over an untrusted file: `parsePremiumExtraction` is the only way
 * in, and it bounds lengths, list sizes and formats. Absent is '' or 0, never null (structured
 * outputs cap the number of union-typed fields).
 */

export interface PremiumValue {
  value: string;
  page: number;
  quote: string;
}

export interface PremiumFeeCaveat {
  kind: 'tier' | 'per_class' | 'junior' | 'other';
  page: number;
  quote: string;
}

export interface PremiumClass {
  element: string;
  level: string;
  section: string;
  written: string;
  page: number;
}

export interface PremiumTrial {
  name: string;
  date: string;
  classes: PremiumClass[];
}

export interface PremiumPerson {
  name: string;
  role: string;
  page: number;
}

export const PREMIUM_VALUE_KEYS = [
  'show_name',
  'location',
  'pre_entry_fee',
  'day_of_show_fee',
  'junior_handler_fee',
  'start_date',
  'end_date',
  'entry_open_date',
  'entry_close_date',
] as const;

export type PremiumValueKey = (typeof PREMIUM_VALUE_KEYS)[number];

export type PremiumExtraction = Record<PremiumValueKey, PremiumValue> & {
  is_premium: boolean;
  registry: 'AKC' | 'UKC' | 'ASCA' | 'OTHER';
  scent_work: boolean;
  club_name: string;
  fee_caveats: PremiumFeeCaveat[];
  judges: PremiumPerson[];
  officials: PremiumPerson[];
  trials: PremiumTrial[];
};

const str = { type: 'string' } as const;
const int = { type: 'integer' } as const;

function object(properties: Record<string, unknown>) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const list = (items: unknown) => ({ type: 'array', items });
const value = object({ value: str, page: int, quote: str });
const person = object({ name: str, role: str, page: int });

export const PREMIUM_EXTRACTION_SCHEMA = object({
  is_premium: { type: 'boolean' },
  registry: { type: 'string', enum: ['AKC', 'UKC', 'ASCA', 'OTHER'] },
  scent_work: { type: 'boolean' },
  club_name: str,
  ...Object.fromEntries(PREMIUM_VALUE_KEYS.map(key => [key, value])),
  fee_caveats: list(
    object({
      kind: { type: 'string', enum: ['tier', 'per_class', 'junior', 'other'] },
      page: int,
      quote: str,
    })
  ),
  judges: list(person),
  officials: list(person),
  trials: list(
    object({
      name: str,
      date: str,
      classes: list(object({ element: str, level: str, section: str, written: str, page: int })),
    })
  ),
});

const MAX_TEXT = 200;
const MAX_TRIALS = 12;
const MAX_CLASSES = 60;
const MAX_PEOPLE = 40;
const MONEY_KEYS: readonly PremiumValueKey[] = [
  'pre_entry_fee',
  'day_of_show_fee',
  'junior_handler_fee',
];
const DATE_KEYS: readonly PremiumValueKey[] = [
  'start_date',
  'end_date',
  'entry_open_date',
  'entry_close_date',
];

function record(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function items(input: unknown, max: number): Record<string, unknown>[] {
  return Array.isArray(input) ? input.slice(0, max).map(record) : [];
}

function text(input: unknown): string {
  return typeof input === 'string' ? input.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
}

function page(input: unknown): number {
  return typeof input === 'number' && Number.isInteger(input) && input > 0 && input < 1000
    ? input
    : 0;
}

/** A plain dollar amount under $1,000, or '' (a range, a tier table or nonsense). */
function money(input: string): string {
  const match = /^\$?\s*(\d{1,3}(?:\.\d{1,2})?)$/.exec(input);
  return match && Number(match[1]) > 0 ? Number(match[1]).toFixed(2) : '';
}

/** A real calendar day as YYYY-MM-DD, or ''. */
function day(input: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return '';
  const parsed = new Date(`${input}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(input) ? input : '';
}

function premiumValue(input: unknown, key: PremiumValueKey): PremiumValue {
  const source = record(input);
  let read = text(source.value);
  if (MONEY_KEYS.includes(key)) read = money(read);
  if (DATE_KEYS.includes(key)) read = day(read);
  return { value: read, page: page(source.page), quote: text(source.quote) };
}

function people(input: unknown): PremiumPerson[] {
  return items(input, MAX_PEOPLE)
    .map(item => ({ name: text(item.name), role: text(item.role), page: page(item.page) }))
    .filter(item => item.name !== '');
}

export function parsePremiumExtraction(input: unknown): PremiumExtraction {
  const source = record(input);
  const registry = text(source.registry);
  return {
    is_premium: source.is_premium === true,
    registry: registry === 'AKC' || registry === 'UKC' || registry === 'ASCA' ? registry : 'OTHER',
    scent_work: source.scent_work === true,
    club_name: text(source.club_name),
    ...(Object.fromEntries(
      PREMIUM_VALUE_KEYS.map(key => [key, premiumValue(source[key], key)])
    ) as Record<PremiumValueKey, PremiumValue>),
    fee_caveats: items(source.fee_caveats, 20).map(item => {
      const kind = text(item.kind);
      return {
        kind: kind === 'tier' || kind === 'per_class' || kind === 'junior' ? kind : 'other',
        page: page(item.page),
        quote: text(item.quote),
      };
    }),
    judges: people(source.judges),
    officials: people(source.officials),
    trials: items(source.trials, MAX_TRIALS).map(trial => ({
      name: text(trial.name),
      date: day(text(trial.date)),
      classes: items(trial.classes, MAX_CLASSES).map(cls => ({
        element: text(cls.element),
        level: text(cls.level),
        section: text(cls.section),
        written: text(cls.written),
        page: page(cls.page),
      })),
    })),
  };
}
