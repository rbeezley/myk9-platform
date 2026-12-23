// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareToBaseline, renderReport, runCli, scanDeadCode } from './dead-code';

const SRC = 'apps/myk9show/src';
const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'dead-code-'));
  roots.push(root);
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  return root;
}

const FIXTURE = {
  [`${SRC}/main.tsx`]: `
    import './sideEffect';
    import { Button } from '@/ui';
    import type { Row } from './types';
    const Page = lazy(() => import('./pages/LazyPage'));
    new Worker(new URL('./worker.ts', import.meta.url));
  `,
  [`${SRC}/sw-custom.ts`]: `import { cache } from './swCache';`,
  [`${SRC}/swCache.ts`]: 'export const cache = 1;',
  [`${SRC}/sideEffect.ts`]: 'window.ready = true;',
  [`${SRC}/types.ts`]: 'export type Row = string;',
  [`${SRC}/ui/index.ts`]: `export * from './Button';`,
  [`${SRC}/ui/Button.tsx`]: 'export const Button = 1;',
  [`${SRC}/pages/LazyPage.tsx`]: 'export default 1;',
  [`${SRC}/worker.ts`]: 'export {};',
  [`${SRC}/orphan.ts`]: `import { helper } from './orphanHelper';`,
  [`${SRC}/orphanHelper.ts`]: 'export const helper = 1;',
  [`${SRC}/tested.ts`]: 'export const tested = 1;',
  [`${SRC}/tested.test.ts`]: `import { tested } from './tested';`,
  [`${SRC}/test/fixtures.ts`]: 'export const fixture = 1;',
  [`${SRC}/scrubber.ts`]: 'export const scrub = 1;',
  [`${SRC}/setup.ts`]: 'export {};',
  [`${SRC}/globals.d.ts`]: 'declare const x: number;',
  'scripts/tool.ts': `import { scrub } from '../${SRC}/scrubber';`,
  // A build config that names the test setup must not drag its imports into use.
  'apps/myk9show/vite.config.ts': `export default { build: { entry: 'src/setup.ts' }, test: { setupFiles: ['src/test/setup.ts'] } };`,
  'apps/myk9show/vitest.config.ts': `export default { setupFiles: ['src/test/setup.ts', 'src/polyfill.ts'] };`,
  [`${SRC}/test/setup.ts`]: `import '../clock';`,
  [`${SRC}/clock.ts`]: 'export {};',
  [`${SRC}/polyfill.ts`]: 'export {};',
  '.claude/worktrees/copy/scripts/tool.ts': `import '../../../../${SRC}/orphan';`,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('scanDeadCode', () => {
  it('flags orphans and test-only files, and nothing the app or tooling loads', () => {
    expect(scanDeadCode(repo(FIXTURE))).toEqual({
      unreferenced: [`${SRC}/orphan.ts`, `${SRC}/orphanHelper.ts`],
      // Only test setup loads these two, so they are not in use by tooling.
      testOnly: [`${SRC}/clock.ts`, `${SRC}/polyfill.ts`, `${SRC}/tested.ts`],
    });
  });

  it('refuses to report when an entry point has moved', () => {
    expect(() => scanDeadCode(repo({ [`${SRC}/main.tsx`]: '' }))).toThrow(/sw-custom\.ts/);
  });
});

describe('compareToBaseline', () => {
  it('lists only new files, and notes entries that are no longer unused', () => {
    const report = compareToBaseline(
      { unreferenced: ['a.ts', 'b.ts'], testOnly: ['c.ts'] },
      // c.ts was recorded while it was unreferenced: changing group is not news.
      ['a.ts', 'c.ts', 'deleted.ts']
    );
    expect(report).toEqual({ unreferenced: ['b.ts'], testOnly: [], stale: ['deleted.ts'] });
    expect(renderReport(report)).toContain('- b.ts');
    expect(renderReport(report)).toContain('1 baseline entries are no longer unused');
  });
});

describe('runCli', () => {
  const capture = () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
      out.push(String(chunk));
      return true;
    });
    return out;
  };

  it('reports only what appeared after the baseline was written, without failing', () => {
    vi.stubEnv('GITHUB_ACTIONS', '');
    const root = repo(FIXTURE);
    const args = [`--root=${root}`, '--baseline=baseline.json'];
    const out = capture();

    runCli([...args, '--update-baseline']);
    runCli(args);
    expect(out.join('')).toContain('0 newly unreferenced, 0 newly test-only');

    writeFileSync(join(root, SRC, 'fresh.ts'), 'export const fresh = 1;');
    out.length = 0;
    runCli(args);
    expect(out.join('')).toContain(`- ${SRC}/fresh.ts`);
    expect(out.join('')).not.toContain('orphan');
    expect(process.exitCode).toBeUndefined();
  });

  it('annotates new files and writes the run summary in CI', () => {
    const root = repo(FIXTURE);
    const summary = join(root, 'summary.md');
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
    const out = capture();

    runCli([`--root=${root}`, '--baseline=none.json']);

    expect(out.join('')).toContain(`::warning file=${SRC}/orphan.ts::`);
    expect(readFileSync(summary, 'utf8')).toContain('Newly test-only');
  });
});
