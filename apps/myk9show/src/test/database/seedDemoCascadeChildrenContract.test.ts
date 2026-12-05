import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2793: the SQL half (supabase/tests/seed_demo_cascade_children_test.sql)
 * proves the declared list equals the live ON DELETE CASCADE children of each
 * parent supabase/seed-demo.sql resets in place. This is the other half: every
 * declared child has a live (comments stripped) DELETE in the seed keyed on the
 * parent's seeded ids, so "handled in the seed AND in the list" is mechanical.
 * No exemptions: a child whose declared rows are upserted still needs its clear
 * (docs/lessons/README.md#cascade-delete-vs-upsert).
 *
 * A declared child with a NULL scope must be FULLY cleared: a DELETE whose WHERE
 * is exactly `<fk> IN (<the parent's seeded ids>)`, so an extra predicate cannot
 * pass as handled. A text scope marks a deliberately partial clear and is allowed
 * a live DELETE keyed on those ids with other predicates. A scope is never for a
 * child whose declared rows are upserted; this test cannot tell, so reviewers do.
 *
 * Source text only: it cannot prove the DELETE reaches the right rows. A reseed
 * run does.
 */

const repoRoot = resolve(__dirname, '../../../../..');
const sqlTest = readFileSync(
  resolve(repoRoot, 'supabase/tests/seed_demo_cascade_children_test.sql'),
  'utf8'
);
const seed = readFileSync(resolve(repoRoot, 'supabase/seed-demo.sql'), 'utf8')
  // Drop block and line comments so a commented-out statement cannot satisfy a match.
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/--[^\n]*/g, '');

// Seeded ids of each parent the seed resets in place.
const PARENT_IDS: Record<string, string[]> = {
  'public.clubs': ['000000000001', '000000000002'].map(n => `dededede-0000-0000-0000-${n}`),
  'public.dogs': ['41', '42', '43', '44', '45', '46'].map(
    n => `dededede-0000-0000-0000-0000000000${n}`
  ),
};

interface Declared {
  parent: string;
  child: string;
  fkColumn: string;
  scope: string | null;
}

function declaredChildren(): Declared[] {
  const block = sqlTest.match(
    /-- BEGIN DECLARED CASCADE CHILDREN\n([\s\S]*?)-- END DECLARED CASCADE CHILDREN/
  );
  if (!block) throw new Error('declared cascade children marker block not found');
  // Every row line must parse: a line the pattern skips would drop that child from
  // this contract while the SQL half still counts it as declared. A row this
  // pattern cannot read (another schema, a composite key, a quote in the scope)
  // fails here so the pattern is extended, never silently ignored.
  const row =
    /^\(\s*'(public\.\w+)'\s*,\s*'(public\.\w+)'\s*,\s*'(\w+)'\s*,\s*(NULL|'[^']*')\s*\),?$/i;
  return block[1]
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('--'))
    .map(line => {
      const m = line.match(row);
      if (!m) throw new Error(`unparsed declared cascade child row: ${line}`);
      return {
        parent: m[1],
        child: m[2],
        fkColumn: m[3],
        scope: m[4].toUpperCase() === 'NULL' ? null : m[4].slice(1, -1),
      };
    });
}

describe('seed-demo handles every declared cascade child (MYK9-2793)', () => {
  const declared = declaredChildren();

  it('declares children for every parent the seed resets in place', () => {
    expect(new Set(declared.map(d => d.parent))).toEqual(new Set(Object.keys(PARENT_IDS)));
  });

  it.each(declared)('$parent -> $child has a live DELETE for the seeded parent rows', d => {
    const deletes =
      seed.match(new RegExp(`DELETE FROM ${d.child.replace('.', '\\.')}\\b[^;]*;`, 'g')) ?? [];
    const parentIds = PARENT_IDS[d.parent];
    const keyed = (del: string) =>
      new RegExp(`\\b${d.fkColumn}\\s+IN\\s*\\(`).test(del) &&
      parentIds.every(id => del.includes(`'${id}'`));
    const full = (del: string) => {
      const m = del.match(
        new RegExp(
          `^DELETE FROM ${d.child.replace('.', '\\.')}\\s+WHERE\\s+${d.fkColumn}\\s+IN\\s*\\(([^)]*)\\)\\s*;$`
        )
      );
      if (!m) return false;
      const ids = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
      return ids.length === parentIds.length && parentIds.every(id => ids.includes(id));
    };
    if (d.scope === null) {
      expect(
        deletes.some(full),
        `${d.child} needs a DELETE WHERE ${d.fkColumn} IN (<ids>) with no other predicate for ${d.parent}`
      ).toBe(true);
    } else {
      expect(
        deletes.some(keyed),
        `${d.child} is not cleared by seed-demo.sql for ${d.parent}`
      ).toBe(true);
    }
  });
});
