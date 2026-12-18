import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKGROUND_IDEMPOTENT_RPCS, READ_ONLY_RPCS } from '@/services/database/rpcClassification';
import { WRITE_RPCS } from './rpcWriteNames';

// MYK9-3227: every RPC name the app calls must be classified, so a new read cannot silently
// skip the client deadline in readDeadlineFetch.ts.
const APP_SRC = resolve(__dirname, '../..');
const PACKAGES = resolve(APP_SRC, '../../../packages');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test', '__tests__', 'e2e']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) ? [path] : [];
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

const classified = new Set([...READ_ONLY_RPCS, ...BACKGROUND_IDEMPOTENT_RPCS, ...WRITE_RPCS]);

describe('RPC deadline classification (MYK9-3227)', () => {
  const found = new Set<string>();
  for (const root of [
    APP_SRC,
    ...['replication', 'ringside', 'scoring', 'secretary'].map(p => join(PACKAGES, p, 'src')),
  ]) {
    for (const file of sourceFiles(root)) {
      for (const name of rpcNamesIn(readFileSync(file, 'utf8'))) found.add(name);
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

  it('puts no name in two sets', () => {
    const all = [...READ_ONLY_RPCS, ...BACKGROUND_IDEMPOTENT_RPCS, ...WRITE_RPCS];
    expect(all.length).toBe(classified.size);
  });

  it('keeps the plural judge and hide-count names the app calls', () => {
    expect(READ_ONLY_RPCS.has('get_shows_judges')).toBe(true);
    expect(READ_ONLY_RPCS.has('get_shows_class_hide_counts')).toBe(true);
  });
});
