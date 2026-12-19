import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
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

/**
 * Parses the file, so comments are never read and a `/*` inside a string cannot swallow code.
 * `called`: string literals inside the first argument of any call whose callee text mentions `rpc`
 * (covers `supabase.rpc('x')`, `(supabase.rpc as T)('x')`, `rpc(flag ? 'a' : 'b')`), inside an
 * `rpc:` property, or initializing a `*_RPC` constant. `literals`: every string literal.
 */
function scanSource(source: string, path: string): { called: string[]; literals: string[] } {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const called: string[] = [];
  const literals: string[] = [];
  const NAME = /^[a-z][a-z0-9_]+$/;
  /** A function name written as a literal, possibly behind a ternary, parentheses or a cast. */
  const collectName = (node: ts.Node, into: string[]) => {
    if (ts.isStringLiteralLike(node)) {
      if (NAME.test(node.text)) into.push(node.text);
    } else if (ts.isConditionalExpression(node)) {
      collectName(node.whenTrue, into);
      collectName(node.whenFalse, into);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      collectName(node.expression, into);
    }
  };
  /** The invoked name only: `.rpc`, `calendarFeedRpc`, `(supabase.rpc as T)`; not a chained `.order`. */
  const isRpcCallee = (callee: ts.Expression): boolean => {
    let inner: ts.Expression = callee;
    while (
      ts.isParenthesizedExpression(inner) ||
      ts.isAsExpression(inner) ||
      ts.isNonNullExpression(inner)
    ) {
      inner = inner.expression;
    }
    const name = ts.isPropertyAccessExpression(inner)
      ? inner.name.text
      : ts.isIdentifier(inner)
        ? inner.text
        : '';
    return /rpc/i.test(name) && !/error/i.test(name);
  };
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && NAME.test(node.text)) literals.push(node.text);
    if (ts.isCallExpression(node) && isRpcCallee(node.expression)) {
      // Only the first argument names the function; later ones are its parameters.
      if (node.arguments[0]) collectName(node.arguments[0], called);
    }
    if (ts.isPropertyAssignment(node) && node.name.getText(file) === 'rpc') {
      // `rpc: { name: 'x', fields: {...} }`, possibly behind a ternary: take only the `name` values.
      const names = (inner: ts.Node) => {
        if (ts.isPropertyAssignment(inner) && inner.name.getText(file) === 'name') {
          collectName(inner.initializer, called);
        }
        ts.forEachChild(inner, names);
      };
      names(node.initializer);
    }
    if (
      ts.isVariableDeclaration(node) &&
      /_RPC/.test(node.name.getText(file)) &&
      node.initializer
    ) {
      collectName(node.initializer, called);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { called, literals };
}

const scanFile = (path: string) => scanSource(readFileSync(path, 'utf8'), path);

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

describe('RPC deadline classification (MYK9-3227)', () => {
  const found = new Set<string>();
  /** Names a real call site passes to an rpc helper (the strict match). */
  const called = new Set<string>();
  const dbFunctions = databaseFunctionNames();
  const packageRoots = readdirSync(PACKAGES).map(p => join(PACKAGES, p, 'src'));
  for (const root of [APP_SRC, ...packageRoots].filter(dir => existsSync(dir))) {
    for (const file of sourceFiles(root)) {
      const scanned = scanFile(file);
      for (const name of scanned.called) {
        found.add(name);
        called.add(name);
      }
      for (const name of scanned.literals) if (dbFunctions.has(name)) found.add(name);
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

  it('sees cast calls and variable-dispatched names a plain `.rpc(` match would miss', () => {
    // `(supabase.rpc as CallableFunction)('person_email_lock_facts', ...)`
    expect(called.has('person_email_lock_facts')).toBe(true);
    // `const fn = grant ? 'grant_club_secretary' : 'revoke_club_secretary'; supabase.rpc(fn, ...)`:
    // the name reaches the call through a variable, so only the literal scan finds it.
    expect(found.has('grant_club_secretary')).toBe(true);
    expect(found.has('revoke_club_secretary')).toBe(true);
  });

  it('does not read names out of comments or past a /* inside a string', () => {
    const source = [
      "const accept = 'image/*';",
      "rpc('seen_after_string');",
      "/* note: rpc('hidden_in_comment') */",
    ].join('\n');
    expect(scanSource(source, 'sample.ts').called).toEqual(['seen_after_string']);
  });

  it('reads the function name, not a chained query modifier or an error helper', () => {
    const source = [
      "supabase.rpc('get_show_judges', args).order('created_at');",
      "rpcClient.from('shows');",
      "formatRpcError('not_found');",
      "(supabase.rpc as T)('cast_call');",
    ].join('\n');
    expect(scanSource(source, 'sample.ts').called).toEqual(['get_show_judges', 'cast_call']);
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
