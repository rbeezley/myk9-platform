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
 * Source text only: it cannot prove the DELETE reaches the right rows. A reseed
 * run does.
 */

const repoRoot = resolve(__dirname, '../../../../..');
const sqlTest = readFileSync(
  resolve(repoRoot, 'supabase/tests/seed_demo_cascade_children_test.sql'),
  'utf8'
);
const seed = readFileSync(resolve(repoRoot, 'supabase/seed-demo.sql'), 'utf8').replace(
  /--[^\n]*/g,
  ''
);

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
}

function declaredChildren(): Declared[] {
  const block = sqlTest.match(
    /-- BEGIN DECLARED CASCADE CHILDREN\n([\s\S]*?)-- END DECLARED CASCADE CHILDREN/
  );
  if (!block) throw new Error('declared cascade children marker block not found');
  return [...block[1].matchAll(/\('(public\.\w+)', '(public\.\w+)', '(\w+)'\)/g)].map(m => ({
    parent: m[1],
    child: m[2],
    fkColumn: m[3],
  }));
}

describe('seed-demo handles every declared cascade child (MYK9-2793)', () => {
  const declared = declaredChildren();

  it('declares children for every parent the seed resets in place', () => {
    expect(new Set(declared.map(d => d.parent))).toEqual(new Set(Object.keys(PARENT_IDS)));
  });

  it.each(declared.map(d => [d.parent, d.child, d] as const))(
    '%s -> %s has a live DELETE for the seeded parent rows',
    (_parent, _child, d) => {
      const deletes =
        seed.match(new RegExp(`DELETE FROM ${d.child.replace('.', '\\.')}\\b[^;]*;`, 'g')) ?? [];
      const handled = deletes.some(
        del =>
          new RegExp(`\\b${d.fkColumn}\\s+IN\\s*\\(`).test(del) &&
          PARENT_IDS[d.parent].every(id => del.includes(`'${id}'`))
      );
      expect(handled, `${d.child} is not cleared by seed-demo.sql for ${d.parent}`).toBe(true);
    }
  );
});
