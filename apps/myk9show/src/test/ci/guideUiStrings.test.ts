// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  baselineReport,
  checkGuides,
  guideRole,
  renderedCorpus,
  repoSourceRoots,
  runGuides,
  type Allowlist,
} from '../../../../../scripts/qa/guide-ui-strings';

/**
 * MYK9-2397: a guide that quotes UI text the app no longer has fails CI with file and line.
 * The fixture is a tiny fake guide plus a fake source tree; the last test runs the real guides.
 */
const repoRoot = resolve(import.meta.dirname, '../../../../..');
const none: Allowlist = { nonUi: [], knownDrift: [] };

describe('guide UI strings (fixture)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'guide-ui-'));
    mkdirSync(join(dir, 'guides'));
    mkdirSync(join(dir, 'src'));
    writeFileSync(
      join(dir, 'src', 'Page.tsx'),
      "export const P = () => <button>Show Desk</button>;\nconst t = 'Needs attention';\n"
    );
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (guide: string, allow: Allowlist = none) => {
    writeFileSync(join(dir, 'guides', 'fake-guide.md'), guide);
    return checkGuides(join(dir, 'guides'), [join(dir, 'src')], allow);
  };

  it('passes a label the app has, bold or quoted, in any case', () => {
    expect(run('Open **Show Desk**.\n\nThe "needs attention" strip.\n')).toEqual([]);
  });

  it('fails a removed label with the guide file and line', () => {
    const findings = run('Intro.\n\nChoose **Show Desk**, then **Judge Supplies**.\n');
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ line: 3, text: 'Judge Supplies' });
    expect(findings[0]?.file).toMatch(/fake-guide\.md$/);
  });

  it('passes an allowlisted quote and checks each part of a path', () => {
    expect(run('Dog **Maple Leaf** won.\n', { nonUi: ['Maple Leaf'], knownDrift: [] })).toEqual([]);
    const findings = run('Go to **Show Desk → Old Tab**.\n');
    expect(findings.map(f => f.text)).toEqual(['Old Tab']);
  });

  it('confirms a quote on a walked screen, and counts one found only in the source', () => {
    writeFileSync(
      join(dir, 'guides', 'fake-guide.md'),
      'Open **Show Desk**, then **Needs attention**, then **Composed 5 label**.\n'
    );
    const record = JSON.stringify({
      version: 1,
      screens: [{ screen: 's', role: 'secretary', lines: ['Show Desk', 'Composed 5 label'] }],
    });
    const run2 = runGuides(join(dir, 'guides'), [join(dir, 'src')], none, renderedCorpus(record));
    expect(run2.findings).toEqual([]);
    expect(Object.values(run2.unwalked)).toEqual([1]);
    // Found on the screen but in no source string: counted apart, so a stale record cannot hide a drop.
    expect(Object.values(run2.renderedOnly)).toEqual([1]);
    expect(baselineReport(run2.renderedOnly, {}, 'renderedOnly').problems).toHaveLength(1);
  });

  it('confirms a guide only from the screens its own role walked', () => {
    const record = JSON.stringify({
      version: 1,
      screens: [
        { screen: 'a', role: 'secretary', lines: ['Show Desk'] },
        { screen: 'b', role: 'exhibitor', lines: ['My Dogs'] },
      ],
    });
    expect(renderedCorpus(record, 'exhibitor')).toBe('my dogs');
    expect(renderedCorpus(record, 'judge')).toBe('');
    expect(renderedCorpus(record)).toContain('show desk');
    expect(guideRole('docs/user-guides/exhibitor-guide.md')).toBe('exhibitor');
    expect(guideRole('docs/user-guides/club-admin-guide.md')).toBe('club-admin');
    expect(guideRole('docs/user-guides/other.md')).toBeUndefined();
    writeFileSync(join(dir, 'guides', 'exhibitor-guide.md'), 'Open **Show Desk**.\n');
    const forRole = (file: string) => {
      const role = guideRole(file);
      return role === undefined ? '' : renderedCorpus(record, role);
    };
    const run3 = runGuides(join(dir, 'guides'), [join(dir, 'src')], none, forRole);
    // "Show Desk" is on a secretary screen only, so the exhibitor guide cannot count it as walked.
    expect(run3.unwalked['docs/user-guides/exhibitor-guide.md']).toBe(1);
  });

  it('fails a guide whose source-only quotes grow past the baseline, and notes a shrink', () => {
    expect(baselineReport({ 'a.md': 3 }, { 'a.md': 2 }).problems).toHaveLength(1);
    expect(baselineReport({ 'a.md': 3 }, {}).problems).toHaveLength(1);
    expect(baselineReport({ 'a.md': 1 }, { 'a.md': 2 })).toMatchObject({
      problems: [],
      notes: [expect.stringContaining('Lower')],
    });
    expect(baselineReport({ 'a.md': 2 }, { 'a.md': 2 })).toEqual({ problems: [], notes: [] });
  });

  it('ignores outlines, headings echoed in text and code fences', () => {
    writeFileSync(join(dir, 'guides', 'x-guide-outline.md'), 'Open **Gone Label**.\n');
    const guide = '## Status meanings\n\nSee **Status meanings**.\n\n```\n**Fenced**\n```\n';
    expect(run(guide)).toEqual([]);
  });
});

describe('guide UI strings (matching rules)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'guide-ui-'));
    mkdirSync(join(dir, 'guides'));
    mkdirSync(join(dir, 'src'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (source: string, guide: string) => {
    writeFileSync(join(dir, 'src', 'Page.tsx'), source);
    writeFileSync(join(dir, 'guides', 'fake-guide.md'), guide);
    return checkGuides(join(dir, 'guides'), [join(dir, 'src')], none).map(f => f.text);
  };

  it('does not count a label that appears only in a comment', () => {
    const source = '// Gone Label was removed\n/** Old Panel */\nexport const x = 1;\n';
    expect(run(source, 'Open **Gone Label** or **Old Panel**.\n')).toEqual([
      'Gone Label',
      'Old Panel',
    ]);
  });

  it('does not match a short label inside a longer word', () => {
    const source = "export const a = 'desktop payment';\n";
    expect(run(source, 'Open **Desk**, then **Pay**.\n')).toEqual(['Desk', 'Pay']);
    expect(run(source, 'See **desktop** and **payment**.\n')).toEqual([]);
  });

  it('splits a path only on arrows or a spaced greater-than', () => {
    const source = "export const a = ['Show Desk', 'Thing'];\n";
    expect(run(source, 'Go to **Gone > Thing**.\n')).toEqual(['Gone']);
    expect(run(source, 'Go to **Gone>Thing**.\n')).toEqual(['Gone>Thing']);
    expect(run(source, 'Go to **Show Desk > Gone**.\n')).toEqual(['Gone']);
    expect(run(source, 'Go to **Show Desk -> Gone**.\n')).toEqual(['Gone']);
  });

  it('matches the static text of a template literal and JSX attribute strings', () => {
    const source =
      'export const a = (n: number) => `Check in ${n} entries`;\n' +
      'export const b = <input placeholder="Search dogs" aria-label="Dog name" />;\n';
    expect(
      run(source, 'Press **Check in**, **entries**, **Search dogs**, **Dog name**.\n')
    ).toEqual([]);
  });
  it('checks short, punctuated and lone-bold labels instead of skipping them by shape', () => {
    const source = "export const a = 'Show Desk';\n";
    expect(run(source, 'Tap **NQ** or **+**.\n')).toEqual(['NQ', '+']);
    expect(run(source, 'Pick **Join this show?** here.\n')).toEqual(['Join this show']);
    expect(run(source, '**Entry Forms → Actions → Waitlist**\n')).toEqual([
      'Entry Forms',
      'Actions',
      'Waitlist',
    ]);
    expect(
      run("export const a = ['NQ', 'Join this show?'];\n", 'Tap **NQ**, **Join this show?**.\n')
    ).toEqual([]);
  });

  it('allows prose only through the nonUi allowlist', () => {
    writeFileSync(join(dir, 'src', 'Page.tsx'), "export const a = 'Show Desk';\n");
    writeFileSync(join(dir, 'guides', 'fake-guide.md'), '**A lead-in line**\n');
    const allow: Allowlist = { nonUi: ['A lead-in line'], knownDrift: [] };
    expect(checkGuides(join(dir, 'guides'), [join(dir, 'src')], allow)).toEqual([]);
  });

  it('reads a span that wraps onto the next line, with or without a blockquote prefix', () => {
    writeFileSync(join(dir, 'src', 'Page.tsx'), "export const a = 'Show Desk';\n");
    writeFileSync(
      join(dir, 'guides', 'fake-guide.md'),
      'Intro.\n\nOpen **Show\nDesk** then **Gone\nLabel** now.\n\n> It shows **Another\n> Gone Label** here.\n'
    );
    const findings = checkGuides(join(dir, 'guides'), [join(dir, 'src')], none);
    expect(findings.map(f => [f.text, f.line])).toEqual([
      ['Gone Label', 4],
      ['Another Gone Label', 7],
    ]);
  });

  it('ignores strings that are not UI: import paths, require, import() and type positions', () => {
    const source = [
      "import x from './Removed Panel';",
      "export { y } from './Gone Export';",
      "const z = require('./Old Require');",
      "const w = import('./Lazy Chunk');",
      "type T = 'Type Only Label';",
      "export const ok = 'Show Desk';",
    ].join('\n');
    expect(
      run(
        source,
        'See **Removed Panel**, **Gone Export**, **Old Require**, **Lazy Chunk**, **Type Only Label**.\n'
      )
    ).toEqual(['Removed Panel', 'Gone Export', 'Old Require', 'Lazy Chunk', 'Type Only Label']);
  });

  it('tolerates a known-drift label only up to its recorded count, per guide file', () => {
    writeFileSync(join(dir, 'src', 'Page.tsx'), "export const a = 'Show Desk';\n");
    const allow: Allowlist = {
      nonUi: [],
      knownDrift: [{ file: 'fake-guide.md', text: 'Old Label', count: 2 }],
    };
    const check = (guides: Record<string, string>) => {
      for (const [name, body] of Object.entries(guides))
        writeFileSync(join(dir, 'guides', name), body);
      return checkGuides(join(dir, 'guides'), [join(dir, 'src')], allow).map(
        f => `${f.file.split('/').pop()}:${f.line}`
      );
    };
    expect(check({ 'fake-guide.md': 'A **Old Label** and **Old Label**.\n' })).toEqual([]);
    expect(
      check({ 'fake-guide.md': 'A **Old Label** and **Old Label**.\n\nThird **Old Label**.\n' })
    ).toEqual(['fake-guide.md:3']);
    expect(
      check({ 'fake-guide.md': 'One **Old Label**.\n', 'other-guide.md': 'Also **Old Label**.\n' })
    ).toEqual(['other-guide.md:1']);
  });
});

describe('the published guides', () => {
  // Parses every source file with the TypeScript scanner; ~25s on a CI runner, so give it headroom.
  it('quote no UI text the app has removed', { timeout: 120_000 }, () => {
    const allow = JSON.parse(
      readFileSync(join(repoRoot, 'scripts/qa/guide-ui-strings.allowlist.json'), 'utf8')
    ) as Allowlist;
    const rendered = renderedCorpus(
      readFileSync(join(repoRoot, 'docs/user-guides/rendered-text.json'), 'utf8')
    );
    const run = runGuides(
      join(repoRoot, 'docs/user-guides'),
      repoSourceRoots(repoRoot),
      allow,
      rendered
    );
    const findings = [
      ...run.findings.map(f => `${f.file.replace(repoRoot + '/', '')}:${f.line} "${f.text}"`),
      ...baselineReport(run.unwalked, allow.unwalkedBaseline).problems,
      ...baselineReport(run.renderedOnly, allow.renderedOnlyBaseline, 'renderedOnly').problems,
    ];
    expect(findings).toEqual([]);
  });
});
