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
 * Catches literal writes only. A value passed through a variable or mapper is not seen.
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

/** Writers that predate the guard. Lower a count when one goes; never add an entry. */
const EXISTING_TS_WRITES: Record<string, number> = {
  'apps/myk9show/src/services/mappers/scoringMappers.ts': 1,
  'apps/myk9show/supabase/functions/_shared/entryFromCartItem.ts': 1,
};

const TS_WRITES = [
  // { entry_status: 'paid' }, row.entryStatus = 'draft'
  new RegExp(`\\b(entry_status|entryStatus)\\??\\s*(:|=(?!=))\\s*['"\`](${RETIRED})['"\`]`, 'g'),
  // updateEntryStatus(id, 'completed'), bulkUpdateStatus(ids, 'absent')
  new RegExp(`\\b(updateEntryStatus|bulkUpdateStatus)\\([^()]*,\\s*['"\`](${RETIRED})['"\`]`, 'g'),
];

const SQL_WRITES = [
  // UPDATE entries SET entry_status = 'paid', NEW.entry_status := 'draft'
  new RegExp(`\\bset\\s+entry_status\\s*=\\s*'(${RETIRED})'`, 'gi'),
  new RegExp(`\\bentry_status\\s*:=\\s*'(${RETIRED})'`, 'gi'),
];

const count = (patterns: RegExp[], source: string): number =>
  patterns.reduce((total, pattern) => total + [...source.matchAll(pattern)].length, 0);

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
    expect(count(TS_WRITES, "const row = { entry_status: 'paid' };")).toBe(1);
    expect(count(TS_WRITES, "entry.entryStatus = 'completed';")).toBe(1);
    expect(count(TS_WRITES, "await updateEntryStatus(entry.id, 'absent');")).toBe(1);
    expect(count(TS_WRITES, "if (entry.entry_status === 'paid') return;")).toBe(0);
    expect(count(TS_WRITES, "const row = { entry_status: 'confirmed' };")).toBe(0);
    expect(count(SQL_WRITES, "UPDATE entries SET entry_status = 'paid';")).toBe(1);
    expect(count(SQL_WRITES, "NEW.entry_status := 'no-status';")).toBe(1);
    expect(count(SQL_WRITES, "WHERE entry_status = 'paid'")).toBe(0);
  });

  it('app, package and function code adds none', () => {
    const found: Record<string, number> = {};
    for (const file of TS_ROOTS.flatMap(root => sourceFiles(resolve(REPO, root)))) {
      const writes = count(TS_WRITES, stripComments(readFileSync(file, 'utf8')));
      if (writes > 0) found[relative(REPO, file).replace(/\\/g, '/')] = writes;
    }
    expect(found).toEqual(EXISTING_TS_WRITES);
  });

  it('new migrations add none', () => {
    const dir = resolve(REPO, 'supabase/migrations');
    const offenders = readdirSync(dir)
      .filter(name => /^\d{14}_.*\.sql$/.test(name) && name.slice(0, 14) > LAST_EXISTING_MIGRATION)
      .filter(name => count(SQL_WRITES, stripComments(readFileSync(join(dir, name), 'utf8'))) > 0);
    expect(offenders).toEqual([]);
  });
});
