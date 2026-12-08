// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Two tracked paths that differ only by letter case (`JudgeOfflineLine.tsx` beside
 * `judgeOfflineLine.ts`) work on Linux and macOS-in-CI but resolve to the wrong file on a
 * case-insensitive checkout (Windows), where an import silently loads the sibling (MYK9-2881).
 */
const REPO_ROOT = resolve(__dirname, '../../../../..');

describe('tracked file names', () => {
  it('never differ from another tracked path only by case', () => {
    const files = execFileSync('git', ['ls-files', '-z'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter(Boolean);
    // Only importable module files matter: an extensionless import resolves among these, so
    // `Foo.tsx` beside `foo.ts` is a trap while `Foo.tsx` beside `foo.css` is not.
    const byStem = new Map<string, string[]>();
    for (const file of files.filter(f => /\.(?:[cm]?[jt]sx?)$/.test(f))) {
      const key = file.toLowerCase().replace(/\.[^./]+$/, '');
      byStem.set(key, [...(byStem.get(key) ?? []), file]);
    }
    const collisions = [...byStem.values()].filter(
      group => new Set(group.map(f => f.replace(/\.[^./]+$/, ''))).size > 1
    );
    expect(collisions).toEqual([]);
  });
});
