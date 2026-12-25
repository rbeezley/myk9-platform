// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findSelectSites, type ReadFile } from './postgrestEmbedGrants';
import { parseSchema, selectProblems } from './postgrestSelectColumns';

/**
 * Real-schema contract for PostgREST reads (MYK9-3583).
 *
 * A select naming a column that does not exist fails the WHOLE request with
 * 42703, and a test that mocks the read cannot see it: `getUserById` asked for
 * `dogs.active`, so Edit Person never loaded the stored address (MYK9-3507).
 * The typed client does not stop it either, because the error only shows in the
 * result type, which callers cast away.
 *
 * Every `.from('<relation>')...select('<string>')` in app and package source is
 * checked against the generated database types (`qa:types-drift` compares those
 * with the live schema). Known limits, none of them checked here: a select built
 * by a function or from a function-local constant; either branch of a ternary;
 * `.join` on a named array (only an inline one is read); a query started by a wrapper
 * (`preferencesTable()`) or held in a variable; a `!hint`, or an embed of a real
 * relation the base has no foreign key to; filter and order column names.
 */

const REPO_ROOT = resolve(__dirname, '../../../../..');
const TYPES = 'packages/supabase/src/types/database.types.ts';

const schema = parseSchema(readFileSync(resolve(REPO_ROOT, TYPES), 'utf8'));

const readRepoFile: ReadFile = rel => {
  try {
    return readFileSync(resolve(REPO_ROOT, rel), 'utf8');
  } catch {
    return undefined; // absent, or tracked but deleted in the working tree
  }
};

describe('postgrest select columns: known answers', () => {
  const problems = (select: string, base = 'people') => selectProblems(schema, base, select);

  it('flags the MYK9-3507 select', () => {
    expect(problems('id, dogs!dogs_owner_id_fkey(id, name, active)')).toEqual([
      'dogs.active does not exist',
    ]);
  });

  it('flags a missing base column, a missing relation and a nested column', () => {
    expect(problems('id, nope')).toEqual(['people.nope does not exist']);
    expect(problems('id, nope_table(id)')).toEqual(['people has no relation nope_table']);
    expect(problems('id, dogs!dogs_owner_id_fkey(id, people!dogs_owner_id_fkey(nope))')).toEqual([
      'people.nope does not exist',
    ]);
  });

  it('reads a select assembled with `+` or `.join`', () => {
    const source = `const A = 'id, ' + 'nope'; const B = ['id', A].join(', ');
      db.from('dogs').select(A); db.from('dogs').select(B);`;
    expect(findSelectSites(source).map(s => s.select)).toEqual(['id, nope', 'id, id, nope']);
  });

  it('accepts aliases, casts, JSON paths, counts and FK-column embeds', () => {
    expect(problems('*, mail:email, id::text, first_name->>x, count')).toEqual([]);
    expect(problems('count(), id.count(), dogs!dogs_owner_id_fkey(count)')).toEqual([]);
    expect(problems('id, owner:owner_id(first_name)', 'dogs')).toEqual([]);
  });
});

describe('postgrest select columns: repository', () => {
  it('every select names columns and relations that exist', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '-z', '--', 'apps/myk9show/src', 'packages/*/src/**'],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    )
      .split('\0')
      .filter(f => /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !f.includes('/test/'));

    const sites = files.flatMap(file =>
      findSelectSites(readRepoFile(file) ?? '', file, readRepoFile).map(site => ({
        ...site,
        file,
      }))
    );

    // Positive controls: the scan reads the types and sees the read that broke.
    expect(schema.size).toBeGreaterThan(100);
    expect(sites.length).toBeGreaterThan(500);
    expect(sites.some(s => s.file.startsWith('packages/'))).toBe(true);
    expect(
      sites.some(
        s => s.file.endsWith('database/users/reads.ts') && s.select.includes('dogs_owner_id_fkey')
      )
    ).toBe(true);

    expect(
      sites.flatMap(s =>
        selectProblems(schema, s.base, s.select).map(p => `${s.file}:${s.line}: ${p}`)
      )
    ).toEqual([]);
  });
});
