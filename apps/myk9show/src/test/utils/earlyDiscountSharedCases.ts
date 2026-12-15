/**
 * MYK9-3098: the early-discount pricing matrix. It lives in
 * supabase/tests/myk9_3098_early_discount_price_test.sql between `-- BEGIN SHARED CASES` and
 * `-- END SHARED CASES`, where CI runs every row through `private.price_entry_fee`. The client
 * quote (`getShowEntryFee`) and checkout (`authoritativeEntryFeeCents`) read the same rows
 * through this parser, so the three cannot drift apart unnoticed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SQL_TEST = resolve(
  __dirname,
  '../../../../../supabase/tests/myk9_3098_early_discount_price_test.sql'
);

export interface EarlyDiscountCase {
  label: string;
  /** shows.pre_entry_fee; null is no pre-entry fee. */
  pre: number | null;
  /** shows.day_of_show_fee; null or 0 is no day-of tier. */
  dos: number | null;
  /** classes.entry_fee; null is no fee of its own. */
  classFee: number | null;
  /** Days from today (show's zone) to the discount's last day; null = no date. */
  endsIn: number | null;
  /** A day-of entry (the registry bucket), whatever the discount. */
  dayOf: boolean;
  /** The fee the server charges, in dollars. */
  expected: number;
}

function sqlNumber(token: string): number | null {
  if (token === 'NULL') return null;
  const value = Number(token);
  if (!Number.isFinite(value)) throw new Error(`not a number: ${token}`);
  return value;
}

function sqlBoolean(token: string): boolean {
  if (token !== 'true' && token !== 'false') throw new Error(`not a boolean: ${token}`);
  return token === 'true';
}

export function readEarlyDiscountSharedCases(): EarlyDiscountCase[] {
  const sql = readFileSync(SQL_TEST, 'utf8');
  const block = sql.split('-- BEGIN SHARED CASES')[1]?.split('-- END SHARED CASES')[0];
  if (!block) throw new Error('shared cases block not found');
  const rows = block.split('\n').filter(line => line.trim().startsWith("('"));
  return rows.map(line => {
    const match = /^\s*\('((?:[^']|'')*)',\s*(.*)\)[,;]\s*$/.exec(line);
    if (!match) throw new Error(`unparsed case row: ${line}`);
    const fields = (match[2] ?? '').split(',').map(field => field.trim());
    if (fields.length !== 6) throw new Error(`expected 6 values: ${line}`);
    const [pre, dos, classFee, endsIn, dayOf, expected] = fields as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const expectedFee = sqlNumber(expected);
    if (expectedFee === null) throw new Error(`expected fee missing: ${line}`);
    return {
      label: (match[1] ?? '').replace(/''/g, "'"),
      pre: sqlNumber(pre),
      dos: sqlNumber(dos),
      classFee: sqlNumber(classFee),
      endsIn: sqlNumber(endsIn),
      dayOf: sqlBoolean(dayOf),
      expected: expectedFee,
    };
  });
}

/** `day` plus `days`, both calendar `YYYY-MM-DD` (UTC arithmetic, no zone involved). */
export function addCalendarDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
