import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  collectDroppedLines,
  compareAdded,
  compareMigrations,
  formatPreview,
  formatReport,
  normalizeSignature,
  parseFunctionDefs,
  PREVIEW_MAX_LINES,
  REPORT_HEADING,
} from './function-dropped-lines';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const fn = (name: string, args: string, body: string[]) =>
  `CREATE OR REPLACE FUNCTION public.${name}(${args})\nRETURNS void\nLANGUAGE plpgsql\nAS $$\nBEGIN\n${body.map(l => `  ${l}`).join('\n')}\nEND;\n$$;\n`;

const V1 = fn('f', 'p_id uuid', ['a := 1;']);
const V2 = fn('f', 'p_id uuid', ['a := 1;', 'registry_id := p_registry;']);
const V3_FROM_V1 = fn('f', 'p_id uuid', ['a := 1;', 'b := 2;']);
const V3_FROM_V2 = fn('f', 'p_id uuid', ['a := 1;', 'registry_id := p_registry;', 'b := 2;']);

const m = (file: string, sql: string) => ({ file, sql });

describe('known answers (MYK9-2798 criterion 1)', () => {
  it('a new definition built from an older copy prints the lines the latest copy added', () => {
    const all = [
      m('20260101000000_a.sql', V1),
      m('20260201000000_b.sql', V2),
      m('20260301000000_c.sql', V3_FROM_V1),
    ];
    const [result] = compareAdded([all[2]!], all);
    expect(result?.comparedWith).toBe('20260201000000_b.sql');
    expect(result?.dropped.map(l => l.text)).toEqual(['registry_id := p_registry;']);
  });

  it('a new definition built from the latest copy prints none of them', () => {
    const all = [
      m('20260101000000_a.sql', V1),
      m('20260201000000_b.sql', V2),
      m('20260301000000_c.sql', V3_FROM_V2),
    ];
    const [result] = compareAdded([all[2]!], all);
    expect(result?.dropped).toEqual([]);
    expect(formatReport([result!])).toBe('');
  });

  it('a function with no earlier definition is silent', () => {
    const all = [m('20260101000000_a.sql', V1)];
    expect(compareAdded(all, all)).toEqual([]);
  });

  it('ignores blank, comment-only and bare keyword lines, and a reformat of whitespace', () => {
    const old = fn('f', 'p_id uuid', ['-- note', '', 'a   :=   1;']);
    const next = fn('f', 'p_id uuid', ['a := 1;']);
    const all = [m('20260101000000_a.sql', old), m('20260201000000_b.sql', next)];
    expect(compareAdded([all[1]!], all)[0]?.dropped).toEqual([]);
  });
});

describe('latest by timestamp (criterion 2)', () => {
  it('orders NNN_ before every 14-digit timestamp and numerically within each', () => {
    const files = [
      '20260101000000_x.sql',
      '195_x.sql',
      '020_x.sql',
      '20250101000000_x.sql',
      '1000_x.sql',
    ];
    expect([...files].sort(compareMigrations)).toEqual([
      '020_x.sql',
      '195_x.sql',
      '1000_x.sql',
      '20250101000000_x.sql',
      '20260101000000_x.sql',
    ]);
  });

  it('compares against the latest earlier file even when the old naming has the most recent text by name order', () => {
    const all = [
      m('195_old.sql', V2),
      m('20260101000000_mid.sql', V1),
      m('20260301000000_new.sql', V3_FROM_V2),
    ];
    // The latest EARLIER definition is the 14-digit V1, so V3 (from V2) does not drop V1's lines, and the lines compared are V1's.
    const [result] = compareAdded([all[2]!], all);
    expect(result?.comparedWith).toBe('20260101000000_mid.sql');
    expect(result?.dropped).toEqual([]);
  });

  it('only files earlier than the new migration count', () => {
    const all = [
      m('20260101000000_a.sql', V1),
      m('20260301000000_c.sql', V3_FROM_V1),
      m('20260401000000_d.sql', V2),
    ];
    expect(compareAdded([all[1]!], all)[0]?.comparedWith).toBe('20260101000000_a.sql');
  });
});

describe('overloads (criterion 3)', () => {
  const two = fn('f', 'p_id uuid, p_n integer', ['a := 1;', 'extra := 2;']);
  it('does not compare a function whose argument lists differ: overloads of different arity', () => {
    const all = [
      m('20260101000000_a.sql', two),
      m('20260201000000_b.sql', V2),
      m('20260301000000_c.sql', fn('f', 'p_id uuid, p_n integer', ['a := 1;'])),
    ];
    const [result] = compareAdded([all[2]!], all);
    expect(result?.comparedWith).toBeUndefined();
    expect(result?.dropped).toEqual([]);
    expect(formatReport([result!])).toContain('could not match: 2 different argument lists');
  });

  it('does not compare overloads of the SAME arity and different types (round 3)', () => {
    const all = [
      m('20260101000000_a.sql', fn('f', 'p_id uuid, p_n integer', ['a := 1;', 'int_only := 2;'])),
      m('20260201000000_b.sql', fn('f', 'p_id uuid, p_t text', ['a := 1;', 'text_only := 3;'])),
      m('20260301000000_c.sql', fn('f', 'p_id uuid, p_n integer', ['a := 1;'])),
    ];
    const [result] = compareAdded([all[2]!], all);
    expect(result?.comparedWith).toBeUndefined();
    expect(result?.unmatched).toContain('not compared');
  });

  it('does not let two overloads defined in one new migration overwrite each other', () => {
    const all = [
      m('20260101000000_a.sql', V1),
      m(
        '20260201000000_b.sql',
        fn('f', 'p_id uuid', ['a := 1;']) + fn('f', 'p_id uuid, p_t text', ['a := 1;'])
      ),
    ];
    const results = compareAdded([all[1]!], all);
    expect(results.map(r => r.unmatched !== undefined)).toEqual([true, true]);
  });

  it('compares a function whose argument list never changed', () => {
    const all = [
      m('20260101000000_a.sql', V2),
      m('20260201000000_b.sql', fn('f', 'p_id uuid', ['a := 1;'])),
    ];
    const [result] = compareAdded([all[1]!], all);
    expect(result?.dropped.map(l => l.text)).toEqual(['registry_id := p_registry;']);
  });

  it('keys an overload by its number of input arguments', () => {
    expect(normalizeSignature('')).toBe('0 args');
    expect(normalizeSignature('p_a uuid')).toBe('1 arg');
    expect(normalizeSignature("p_a uuid, IN p_b text DEFAULT 'x', OUT p_c integer")).toBe('2 args');
  });

  it('is not thrown by unnamed multi-word types, commas in defaults, or arrays', () => {
    expect(normalizeSignature('timestamp with time zone, double precision, uuid')).toBe('3 args');
    expect(normalizeSignature("p_a text DEFAULT 'a, b', p_b integer[] DEFAULT ARRAY[1, 2]")).toBe(
      '2 args'
    );
    expect(
      normalizeSignature('p_a numeric(10, 2) DEFAULT 1, p_b jsonb DEFAULT \'{"k": [1, 2]}\'::jsonb')
    ).toBe('2 args');
  });

  it('says so, rather than guessing, when the same list is spelled two ways', () => {
    const all = [
      m('20260101000000_a.sql', fn('f', 'p_t timestamptz', ['a := 1;', 'old := 2;'])),
      m('20260201000000_b.sql', fn('f', 'p_t timestamp with time zone', ['a := 1;'])),
    ];
    const [result] = compareAdded([all[1]!], all);
    expect(result?.comparedWith).toBeUndefined();
    expect(result?.unmatched).toContain('not compared');
  });

  it('ignores comments inside the argument list, even ones holding parentheses', () => {
    const commented = 'p_id uuid, -- the show (not the trial)\n  /* second ) */ p_n integer';
    expect(normalizeSignature(commented)).toBe('2 args');
    const sql = `CREATE OR REPLACE FUNCTION public.f(\n  ${commented}\n)\nRETURNS void LANGUAGE sql AS $$ SELECT 1 $$;`;
    expect(parseFunctionDefs(sql).map(d => d.signature)).toEqual(['2 args']);
  });
});

describe('parseFunctionDefs', () => {
  it('finds quoted and unqualified names, skips commented headers, ends at the statement semicolon', () => {
    const sql = `-- CREATE OR REPLACE FUNCTION public.ghost(a int)\nCREATE FUNCTION "public"."q"(a int) RETURNS int AS $f$ SELECT ';' $f$ LANGUAGE sql;\nCREATE OR REPLACE FUNCTION g() RETURNS int AS 'select 1; ' LANGUAGE sql;\nSELECT 2;`;
    const defs = parseFunctionDefs(sql);
    expect(defs.map(d => [d.name, d.signature])).toEqual([
      ['q', '1 arg'],
      ['g', '0 args'],
    ]);
    expect(defs[0]?.text.endsWith('LANGUAGE sql;')).toBe(true);
    expect(defs[0]?.startLine).toBe(2);
  });
});

describe('report', () => {
  it('names the heading, the file, the earlier file and each dropped line number', () => {
    const all = [m('20260101000000_a.sql', V2), m('20260301000000_c.sql', V3_FROM_V1)];
    const text = formatReport(compareAdded([all[1]!], all));
    expect(text).toContain(REPORT_HEADING);
    expect(text).toContain(
      '20260301000000_c.sql: f(1 arg) drops 1 line(s) from 20260101000000_a.sql:'
    );
    expect(text).toContain('    7: registry_id := p_registry;');
  });

  it('bounds the console preview', () => {
    const many = fn(
      'f',
      'p_id uuid',
      Array.from({ length: PREVIEW_MAX_LINES + 10 }, (_, i) => `v${i} := ${i};`)
    );
    const all = [
      m('20260101000000_a.sql', many),
      m('20260201000000_b.sql', fn('f', 'p_id uuid', ['a := 1;'])),
    ];
    const preview = formatPreview(compareAdded([all[1]!], all));
    expect(preview).toContain('...and 10 more');
    expect(preview.split('\n').length).toBeLessThan(PREVIEW_MAX_LINES + 6);
  });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' }
  ).trim();
}

describe('collectDroppedLines (real git, path with a space)', () => {
  it('reads only migrations the branch adds and compares them to the HEAD tree', () => {
    const repo = join(mkdtempSync(join(tmpdir(), 'dropped-lines-')), 'my repo');
    dirs.push(join(repo, '..'));
    mkdirSync(join(repo, 'supabase/migrations'), { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(join(repo, 'supabase/migrations/20260101000000_a.sql'), V1);
    writeFileSync(join(repo, 'supabase/migrations/20260201000000_b.sql'), V2);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'base');
    const base = git(repo, 'rev-parse', 'HEAD');
    expect(collectDroppedLines(base, repo)).toEqual([]);
    writeFileSync(join(repo, 'supabase/migrations/20260301000000_c.sql'), V3_FROM_V1);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'rebuild from the old copy');
    const [result] = collectDroppedLines(base, repo);
    expect(result?.file).toBe('20260301000000_c.sql');
    expect(result?.dropped.map(l => l.text)).toEqual(['registry_id := p_registry;']);
  });

  it('sees a newer definition that only the base branch has (diverged refs)', () => {
    const repo = join(mkdtempSync(join(tmpdir(), 'dropped-lines-')), 'my repo');
    dirs.push(join(repo, '..'));
    mkdirSync(join(repo, 'supabase/migrations'), { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(join(repo, 'supabase/migrations/20260101000000_a.sql'), V1);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'original');
    git(repo, 'checkout', '-q', '-b', 'feature');
    git(repo, 'checkout', '-q', 'main');
    writeFileSync(join(repo, 'supabase/migrations/20260201000000_b.sql'), V2);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'base adds the newer definition');
    git(repo, 'checkout', '-q', 'feature');
    writeFileSync(join(repo, 'supabase/migrations/20260301000000_c.sql'), V3_FROM_V1);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'rebuild from the old copy');
    const [result] = collectDroppedLines('main', repo);
    expect(result?.comparedWith).toBe('20260201000000_b.sql');
    expect(result?.dropped.map(l => l.text)).toEqual(['registry_id := p_registry;']);
  });
});
