// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findRenameSpread } from '../../../scripts/check-rename-radius.js';

const entry = 'index-AAAAAAAA.js';
const table = 'route-table-BBBBBBBB.js';
const page = 'AboutPage-CCCCCCCC.js';
const core = 'app-core-DDDDDDDD.js';

const build = (overrides: Record<string, string> = {}, stamps: string[] = []) => ({
  entry,
  stamps,
  chunks: new Map(
    Object.entries({
      [entry]: `import"./${core}";const r=()=>import("./${table}");`,
      [table]: `import{a}from"./${core}";const p=()=>import("./${page}");`,
      [page]: `import{a}from"./${core}";`,
      [core]: 'export const a=1;',
      ...overrides,
    })
  ),
});

describe('rename radius', () => {
  it('passes when nothing imports the files that name the pages', () => {
    expect(findRenameSpread(build(), 3)).toEqual([]);
  });

  it.each([
    ['the route table', table],
    ['the startup file', entry],
  ])('fails when a page imports %s', (_label, lister) => {
    const problems = findRenameSpread(build({ [page]: `import{a}from"./${lister}";` }), 3);
    expect(problems).toContain(`${page} statically imports ${lister}, which names the pages.`);
  });

  it('counts every file a page change renames, through the preload list too', () => {
    const shell = 'shell-EEEEEEEE.js';
    const problems = findRenameSpread(
      build({ [shell]: `const d=["assets/scripts/${page}"];`, [core]: `import"./${shell}";` }),
      3
    );
    expect(problems.join(' ')).toContain('Editing AboutPage would rename 5 files (at most 3).');
  });

  it('fails when a script carries the build stamp', () => {
    const problems = findRenameSpread(
      build({ [core]: 'export const a="2026-12-23T00:00:00.000Z";' }, ['2026-12-23T00:00:00.000Z']),
      3
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${core} carries the build stamp`);
  });

  it('fails rather than passes when the route table is missing', () => {
    const { chunks } = build();
    chunks.delete(table);
    expect(findRenameSpread({ entry, chunks })).toEqual([
      'Expected one route-table file, found 0.',
    ]);
  });
});
