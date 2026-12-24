// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { relativePosix } from '@/test/utils/posixPath';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3540: the app build targets Safari 14.1, where `AbortSignal.timeout` and
 * `AbortSignal.any` are missing. The app's lint rule catches the plain spelling
 * there; packages are not linted and ship in the same bundle, and the rule
 * misses `window.AbortSignal.timeout`, so this scans both.
 */
const REPO = resolve(__dirname, '../../../../..');
const HELPER = 'apps/myk9show/src/lib/abortSignals.ts';
const DIRECT_CALL = /\bAbortSignal\b[\s)!]*(\?\.|\.)\s*(timeout|any)\s*\(/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'test' || name === '__tests__') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [path] : [];
  });
}

const roots = [
  join(REPO, 'apps/myk9show/src'),
  ...readdirSync(join(REPO, 'packages'))
    .map(name => join(REPO, 'packages', name, 'src'))
    .filter(path => statSync(path, { throwIfNoEntry: false })?.isDirectory()),
];

describe('no direct AbortSignal.timeout / AbortSignal.any in shipped source', () => {
  it('matches the spellings that would throw on an old iPad', () => {
    expect('AbortSignal.timeout(1)').toMatch(DIRECT_CALL);
    expect('window.AbortSignal.any([a])').toMatch(DIRECT_CALL);
    expect('(AbortSignal as never) ?? AbortSignal?.timeout (1)').toMatch(DIRECT_CALL);
    expect('typeof AbortSignal.timeout === "function"').not.toMatch(DIRECT_CALL);
  });

  it('finds none outside the fallback helper', () => {
    const offenders = roots
      .flatMap(sourceFiles)
      .filter(path => DIRECT_CALL.test(readFileSync(path, 'utf8')))
      .map(path => relativePosix(REPO, path))
      .filter(path => path !== HELPER);
    expect(offenders).toEqual([]);
  });
});
