import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKGROUND_IDEMPOTENT_RPCS, READ_ONLY_RPCS } from '@/services/database/rpcClassification';
import { NOT_CLIENT_RPCS, WRITE_RPCS } from './rpcWriteNames';

// MYK9-3227: every RPC name the app calls must be classified, so a new read cannot silently
// skip the client deadline in readDeadlineFetch.ts.
const APP_SRC = resolve(__dirname, '../..');
const PACKAGES = resolve(APP_SRC, '../../../packages');
const MIGRATIONS = resolve(APP_SRC, '../../../supabase/migrations');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test', '__tests__', 'e2e']);
// The lists under test would otherwise satisfy their own scan.
const SKIP_FILES = new Set(['rpcClassification.ts', 'readDeadlineFetch.ts']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) &&
      !/\.(test|spec)\./.test(entry.name) &&
      !SKIP_FILES.has(entry.name)
      ? [path]
      : [];
  });
}

/** Names passed to `rpc(...)`-style helpers, plus `*_RPC` constants and `rpc: { name }` objects. */
function rpcNamesIn(source: string): string[] {
  const patterns = [
    /\w*[rR]pc(?!\w*Error)\w*(?:<[^()]*>)?\(\s*['"`]([a-z0-9_]+)['"`]/g,
    /_RPC\w*\s*(?::[^=]+)?=\s*['"`]([a-z0-9_]+)['"`]/g,
    /rpc:\s*\{\s*name:\s*['"`]([a-z0-9_]+)['"`]/g,
  ];
  return patterns.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1]));
}

const classified = new Set([
  ...READ_ONLY_RPCS,
  ...BACKGROUND_IDEMPOTENT_RPCS,
  ...WRITE_RPCS,
  ...NOT_CLIENT_RPCS,
]);

/** Every function the migrations create in public. A call form the patterns below cannot see (a cast
 *  `(supabase.rpc as T)('name')`, a ternary or variable name) still shows up as a string literal. */
function databaseFunctionNames(): Set<string> {
  const names = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const match of sql.matchAll(
      /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\(/gi
    )) {
      names.add(match[1].toLowerCase());
    }
  }
  return names;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function literalsIn(source: string): string[] {
  return [...stripComments(source).matchAll(/['"`]([a-z][a-z0-9_]+)['"`]/g)].map(match => match[1]);
}

describe('RPC deadline classification (MYK9-3227)', () => {
  const found = new Set<string>();
  /** Names a real call site passes to an rpc helper (the strict match). */
  const called = new Set<string>();
  const dbFunctions = databaseFunctionNames();
  const packageRoots = readdirSync(PACKAGES).map(p => join(PACKAGES, p, 'src'));
  for (const root of [APP_SRC, ...packageRoots].filter(dir => existsSync(dir))) {
    for (const file of sourceFiles(root)) {
      const source = readFileSync(file, 'utf8');
      for (const name of rpcNamesIn(source)) {
        found.add(name);
        called.add(name);
      }
      for (const name of literalsIn(source)) if (dbFunctions.has(name)) found.add(name);
    }
  }

  it('finds the rpc calls it is meant to guard', () => {
    expect(found.has('replication_changes_since')).toBe(true);
    expect(found.has('record_app_heartbeat')).toBe(true);
    expect(found.has('get_own_entitlement_context')).toBe(true);
    expect(found.has('ringside_update_entry')).toBe(true);
  });

  it('classifies every rpc the app calls', () => {
    const unclassified = [...found].filter(name => !classified.has(name)).sort();
    expect(
      unclassified,
      'Add each name to READ_ONLY_RPCS (STABLE function), BACKGROUND_IDEMPOTENT_RPCS in services/database/rpcClassification.ts, or a write to WRITE_RPCS in test/ci/rpcWriteNames.ts'
    ).toEqual([]);
  });

  it('sees calls the call patterns cannot match, by their string literal', () => {
    // `(supabase.rpc as CallableFunction)('person_email_lock_facts')` and a ternary name.
    expect(found.has('person_email_lock_facts')).toBe(true);
    expect(called.has('person_email_lock_facts')).toBe(false);
    expect(found.has('grant_club_secretary')).toBe(true);
  });

  it('never lets a called rpc hide in the server-only list', () => {
    expect([...called].filter(name => NOT_CLIENT_RPCS.has(name))).toEqual([]);
  });

  it('puts no name in two sets', () => {
    const all = [
      ...READ_ONLY_RPCS,
      ...BACKGROUND_IDEMPOTENT_RPCS,
      ...WRITE_RPCS,
      ...NOT_CLIENT_RPCS,
    ];
    expect(all.length).toBe(classified.size);
  });

  it('keeps the plural judge and hide-count names the app calls', () => {
    expect(READ_ONLY_RPCS.has('get_shows_judges')).toBe(true);
    expect(READ_ONLY_RPCS.has('get_shows_class_hide_counts')).toBe(true);
  });
});
