// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3771: `entries.entry_status` says where an entry stands. Nine of its words say something
 * another column already holds (money, show day, or nothing), and are to be retired after March
 * 2027. Until then this stops new code from writing them. The database still accepts them.
 *
 * To fix a failure: write the lifecycle word (`submitted`, `confirmed`, ...) and record the other
 * fact where it lives (`payment_status`, `check_in_status`, `is_scored`, `result_status`).
 *
 * Catches a literal in the value being written. A word passed through a variable or mapper is not
 * seen. A migration that only restates an existing writer goes in `RESTATED_WRITERS`.
 */
const REPO = resolve(__dirname, '../../../../..');

const RETIRED = 'no-status|draft|paid|checked-in|at-gate|in-ring|competing|completed|absent';

const TS_ROOTS = [
  'apps/myk9show/src',
  'apps/myk9show/supabase/functions',
  'supabase/functions',
  'packages',
];

/** Migrations up to this one are applied history. */
const LAST_EXISTING_MIGRATION = '20261229231700';

/** Later migrations that copy an existing writer unchanged. */
const RESTATED_WRITERS: readonly string[] = [];

/** Writers that predate the guard. Lower a count when one goes; never add an entry. */
const EXISTING_TS_WRITES: Record<string, number> = {
  // A check-in word in a UI field that happens to be named entryStatus.
  'apps/myk9show/src/components/entries/EntryStatusStepper.tsx': 1,
  'apps/myk9show/src/components/entries/management/checkInDesk/peopleRoster.ts': 1,
  'apps/myk9show/src/hooks/queries/useShowDayData.ts': 1,
  // Real writers.
  'apps/myk9show/src/services/mappers/scoringMappers.ts': 1,
  'apps/myk9show/supabase/functions/_shared/entryFromCartItem.ts': 1,
};

/** `entry_status` given a value, up to the end of that value (which may be a ternary). */
const TS_VALUE =
  /\b(?:entry_status|entryStatus)['"]?\??\s*(?::|=(?!=))([^,;{}()]*(?:\([^()]*\)[^,;{}()]*)*)/g;
/** updateEntryStatus(id, 'completed'), bulkUpdateStatus(ids, 'absent') */
const TS_CALL = /\b(?:updateEntryStatus|bulkUpdateStatus)\([^()]*,([^()]*)\)/g;

const RETIRED_LITERAL = new RegExp(`['"\`](?:${RETIRED})['"\`]`, 'i');
/** A word that is only compared against is read, not written. */
const COMPARISON = /(?:[!=]==?|<>|!=|=)\s*['"`][\w-]+['"`]|\bin\s*\([^()]*\)/gi;

const writesRetired = (value: string): boolean =>
  RETIRED_LITERAL.test(value.replace(COMPARISON, ''));

const countTs = (source: string): number =>
  [TS_VALUE, TS_CALL]
    .flatMap(pattern => [...source.matchAll(pattern)])
    .filter(match => writesRetired(match[1] ?? '')).length;

/** Splits on commas outside brackets and quotes; stops at the bracket that closes the list. */
function splitList(source: string): string[] {
  const parts = [''];
  let depth = 0;
  let quoted = false;
  for (const char of source) {
    if (char === "'") quoted = !quoted;
    if (!quoted && char === '(') depth += 1;
    if (!quoted && char === ')' && depth-- === 0) break;
    if (!quoted && depth === 0 && char === ',') parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map(part => part.trim());
}

/** Every expression a migration writes into `entries.entry_status`. */
function sqlValues(sql: string): string[] {
  const values: string[] = [];
  const inserts = /insert\s+into\s+(?:public\.)?entries\s*\(([^()]*)\)\s*values\s*\(/gi;
  for (const match of sql.matchAll(inserts)) {
    const column = splitList(match[1] ?? '').indexOf('entry_status');
    const row = splitList(sql.slice(match.index + match[0].length));
    if (column >= 0) values.push(row[column] ?? '');
  }
  const updates = /update\s+(?:public\.)?entries\b[^;]*?\bset\b([^;]*)/gi;
  for (const match of sql.matchAll(updates)) {
    const set = (match[1] ?? '').split(/\b(?:where|from|returning)\b(?![^()]*\))/i)[0] ?? '';
    for (const assignment of splitList(set)) {
      const value = /^entry_status\s*=([\s\S]*)$/i.exec(assignment)?.[1];
      if (value) values.push(value);
    }
  }
  // NEW.entry_status := ..., v_entry_status := ...
  for (const match of sql.matchAll(/\bentry_status\s*:=([^;]*)/gi)) values.push(match[1] ?? '');
  return values;
}

const countSql = (sql: string): number => sqlValues(sql).filter(writesRetired).length;

const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|--).*$/gm, '');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    if (['node_modules', 'dist', 'test', '__tests__', 'test-utils'].includes(item.name)) return [];
    const path = join(dir, item.name);
    if (item.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(item.name) && !/\.(test|spec)\.tsx?$/.test(item.name) ? [path] : [];
  });
}

describe('no new writer of a retired entry status word (MYK9-3771)', () => {
  it('catches a write and leaves a comparison alone', () => {
    expect(countTs("const row = { entry_status: 'paid' };")).toBe(1);
    expect(countTs("entry.entryStatus = 'completed';")).toBe(1);
    expect(countTs("await updateEntryStatus(entry.id, 'absent');")).toBe(1);
    expect(countTs("if (entry.entry_status === 'paid') return;")).toBe(0);
    expect(countTs("const row = { entry_status: 'confirmed' };")).toBe(0);
    expect(countSql("UPDATE entries SET entry_status = 'paid';")).toBe(1);
    expect(countSql("NEW.entry_status := 'no-status';")).toBe(1);
    expect(countSql("WHERE entry_status = 'paid'")).toBe(0);
  });

  it('catches a conditional value, a positional insert and a later SET column', () => {
    expect(countTs("const row = { entry_status: isPaid ? 'paid' : 'submitted' };")).toBe(1);
    expect(
      countTs("const row = {\n  entryStatus: done\n    ? 'completed'\n    : 'confirmed',\n};")
    ).toBe(1);
    expect(
      countTs("const row = { entry_status: pay === 'paid' ? 'confirmed' : 'submitted' };")
    ).toBe(0);
    expect(
      countSql("INSERT INTO public.entries (dog_id, entry_status) VALUES (f(a, b), 'paid');")
    ).toBe(1);
    expect(
      countSql("INSERT INTO entries (entry_status, payment_status) VALUES ('submitted', 'paid');")
    ).toBe(0);
    expect(
      countSql(
        "UPDATE entries SET updated_at = now(), entry_status = CASE WHEN x = 'paid' THEN 'completed' END WHERE id = 1;"
      )
    ).toBe(1);
    expect(
      countSql("UPDATE entries SET payment_status = 'paid' WHERE entry_status = 'paid';")
    ).toBe(0);
  });

  it('app, package and function code adds none', () => {
    const found: Record<string, number> = {};
    for (const file of TS_ROOTS.flatMap(root => sourceFiles(resolve(REPO, root)))) {
      const writes = countTs(stripComments(readFileSync(file, 'utf8')));
      if (writes > 0) found[relative(REPO, file).replace(/\\/g, '/')] = writes;
    }
    expect(found).toEqual(EXISTING_TS_WRITES);
  });

  it('new migrations add none', () => {
    const dir = resolve(REPO, 'supabase/migrations');
    const offenders = readdirSync(dir)
      .filter(name => /^\d{14}_.*\.sql$/.test(name) && name.slice(0, 14) > LAST_EXISTING_MIGRATION)
      .filter(name => countSql(stripComments(readFileSync(join(dir, name), 'utf8'))) > 0);
    expect(offenders).toEqual(RESTATED_WRITERS);
  });
});
