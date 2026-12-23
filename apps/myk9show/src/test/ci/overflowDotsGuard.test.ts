// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Overflow menus show sideways dots everywhere (docs/INTENT.md, "One menu, one glyph",
 * MYK9-3432). This fails when a source file brings back an upright-dots icon. A drag handle
 * (GripVertical) is not a menu and is not matched.
 */
const REPO_ROOT = resolve(__dirname, '../../../../..');
const UPRIGHT_DOTS = /\b(?:MoreVertical|EllipsisVertical|DotsVerticalIcon)(?:Icon)?\b/;

describe('overflow menu glyph', () => {
  it('matches the upright-dots icons and leaves drag handles alone', () => {
    expect(UPRIGHT_DOTS.test('<MoreVertical />')).toBe(true);
    expect(UPRIGHT_DOTS.test('<EllipsisVerticalIcon />')).toBe(true);
    expect(UPRIGHT_DOTS.test('<GripVertical /> <MoreHorizontal />')).toBe(false);
  });

  it('is never upright in app or package source', () => {
    const files = execFileSync(
      'git',
      [
        'ls-files',
        '-z',
        '--',
        'apps/*/src/*.tsx',
        'apps/*/src/*.ts',
        'packages/*/src/*.tsx',
        'packages/*/src/*.ts',
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    )
      .split('\0')
      .filter(file => file && !file.endsWith('overflowDotsGuard.test.ts'));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter(file =>
      UPRIGHT_DOTS.test(readFileSync(resolve(REPO_ROOT, file), 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
