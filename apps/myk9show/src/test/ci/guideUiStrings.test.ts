// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkGuides,
  guideRole,
  renderedCorpus,
  runGuides,
  type Allowlist,
} from '../../../../../scripts/qa/guide-ui-strings';

/**
 * MYK9-2397 / MYK9-2415: a guide that quotes UI text no walked screen shows fails CI with file and
 * line. The fixture is a tiny fake guide plus a fake record; the last test runs the real guides.
 */
const repoRoot = resolve(import.meta.dirname, '../../../../..');
const none: Allowlist = { nonUi: [], unreachable: {} };
const record = (lines: string[], role = 'secretary') =>
  JSON.stringify({ version: 1, screens: [{ screen: 's', role, lines }] });
const GUIDE = 'docs/user-guides/fake-guide.md';

describe('guide UI strings (fixture)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'guide-ui-'));
    mkdirSync(join(dir, 'guides'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const screen = renderedCorpus(
    record(['Show Desk', 'Needs attention', 'Thing', 'desktop payment'])
  );
  const run = (guide: string, allow: Allowlist = none, rendered = screen) => {
    writeFileSync(join(dir, 'guides', 'fake-guide.md'), guide);
    return checkGuides(join(dir, 'guides'), allow, rendered);
  };
  const texts = (guide: string, allow: Allowlist = none) => run(guide, allow).map(f => f.text);

  it('passes a label on a walked screen, bold or quoted, in any case', () => {
    expect(run('Open **Show Desk**.\n\nThe "needs attention" strip.\n')).toEqual([]);
  });

  it('fails a label no walked screen shows, with the guide file and line', () => {
    const findings = run('Intro.\n\nChoose **Show Desk**, then **Judge Supplies**.\n');
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ line: 3, text: 'Judge Supplies' });
    expect(findings[0]?.file).toMatch(/fake-guide\.md$/);
  });

  it('passes a non-UI quote and checks each part of a path', () => {
    expect(run('Dog **Maple Leaf** won.\n', { nonUi: ['Maple Leaf'], unreachable: {} })).toEqual(
      []
    );
    expect(texts('Go to **Show Desk → Old Tab**.\n')).toEqual(['Old Tab']);
  });

  it('ignores outlines, headings echoed in text and code fences', () => {
    writeFileSync(join(dir, 'guides', 'x-guide-outline.md'), 'Open **Gone Label**.\n');
    const guide = '## Status meanings\n\nSee **Status meanings**.\n\n```\n**Fenced**\n```\n';
    expect(run(guide)).toEqual([]);
  });

  it('does not match a short label inside a longer word', () => {
    expect(texts('Open **Desk**, then **Pay**.\n')).toEqual(['Pay']);
    expect(texts('See **desktop** and **payment**.\n')).toEqual([]);
  });

  it('splits a path only on arrows or a spaced greater-than', () => {
    expect(texts('Go to **Gone > Thing**.\n')).toEqual(['Gone']);
    expect(texts('Go to **Gone>Thing**.\n')).toEqual(['Gone>Thing']);
    expect(texts('Go to **Show Desk > Gone**.\n')).toEqual(['Gone']);
    expect(texts('Go to **Show Desk -> Gone**.\n')).toEqual(['Gone']);
  });

  it('checks short, punctuated and lone-bold labels instead of skipping them by shape', () => {
    expect(texts('Tap **NQ** or **+**.\n')).toEqual(['NQ', '+']);
    expect(texts('Pick **Join this show?** here.\n')).toEqual(['Join this show']);
    expect(texts('**Entry Forms → Actions → Waitlist**\n')).toEqual([
      'Entry Forms',
      'Actions',
      'Waitlist',
    ]);
  });

  it('reads a span that wraps onto the next line, with or without a blockquote prefix', () => {
    const findings = run(
      'Intro.\n\nOpen **Show\nDesk** then **Gone\nLabel** now.\n\n> It shows **Another\n> Gone Label** here.\n'
    );
    expect(findings.map(f => [f.text, f.line])).toEqual([
      ['Gone Label', 4],
      ['Another Gone Label', 7],
    ]);
  });

  it('confirms a guide only from the screens its own role walked', () => {
    const json = JSON.stringify({
      version: 1,
      screens: [
        { screen: 'a', role: 'secretary', lines: ['Show Desk'] },
        { screen: 'b', role: 'exhibitor', lines: ['My Dogs'] },
      ],
    });
    expect(renderedCorpus(json, 'exhibitor')).toBe('my dogs');
    expect(renderedCorpus(json, 'judge')).toBe('');
    expect(renderedCorpus(json)).toContain('show desk');
    expect(guideRole('docs/user-guides/exhibitor-guide.md')).toBe('exhibitor');
    expect(guideRole('docs/user-guides/club-admin-guide.md')).toBe('club-admin');
    expect(guideRole('docs/user-guides/other.md')).toBeUndefined();
    expect(guideRole('docs/user-guides/no-internet-guide.md')).toEqual([
      'secretary',
      'exhibitor',
      'judge',
    ]);
    expect(renderedCorpus(json, ['secretary', 'exhibitor'])).toBe('show desk\nmy dogs');
    writeFileSync(join(dir, 'guides', 'exhibitor-guide.md'), 'Open **Show Desk**.\n');
    const forRole = (file: string) => {
      const role = guideRole(file);
      return role === undefined ? '' : renderedCorpus(json, role);
    };
    // "Show Desk" is on a secretary screen only, so the exhibitor guide cannot count it as walked.
    expect(runGuides(join(dir, 'guides'), none, forRole).findings.map(f => f.text)).toEqual([
      'Show Desk',
    ]);
  });

  describe('the unreachable list', () => {
    const listed = (text: string): Allowlist => ({
      nonUi: [],
      unreachable: { [GUIDE]: [{ text, why: 'unreachable' }] },
    });
    const runList = (guide: string, allow: Allowlist) => {
      writeFileSync(join(dir, 'guides', 'fake-guide.md'), guide);
      return runGuides(join(dir, 'guides'), allow, screen);
    };

    it('passes a quote named on the list, and only that quote', () => {
      const result = runList(
        'Press **Issue refund** then **Gone Label**.\n',
        listed('Issue refund')
      );
      expect(result.findings.map(f => f.text)).toEqual(['Gone Label']);
      expect(result.listProblems).toEqual([]);
      expect(result.unreachable[GUIDE]).toBe(1);
    });

    it('matches the list in any case and spacing', () => {
      const result = runList('Press **issue   REFUND**.\n', listed('Issue refund'));
      expect(result.findings).toEqual([]);
    });

    it('fails an entry the guide role walked now, so the list only shrinks', () => {
      const result = runList('Open **Show Desk**.\n', listed('Show Desk'));
      expect(result.listProblems).toEqual([expect.stringContaining('walked screen now')]);
    });

    it('fails an entry the guide no longer quotes', () => {
      const result = runList('Open **Show Desk**.\n', listed('Issue refund'));
      expect(result.listProblems).toEqual([expect.stringContaining('no longer quotes')]);
    });

    it('fails a list kept for a guide that no longer exists', () => {
      const allow: Allowlist = {
        nonUi: [],
        unreachable: { 'docs/user-guides/gone-guide.md': [{ text: 'X', why: 'unreachable' }] },
      };
      const result = runList('Open **Show Desk**.\n', allow);
      expect(result.listProblems).toEqual([expect.stringContaining('no such guide')]);
    });

    it('does not apply one guide’s list to another guide', () => {
      writeFileSync(join(dir, 'guides', 'other-guide.md'), 'Press **Issue refund**.\n');
      const allow = listed('Issue refund');
      writeFileSync(join(dir, 'guides', 'fake-guide.md'), 'Press **Issue refund**.\n');
      const result = runGuides(join(dir, 'guides'), allow, screen);
      expect(result.findings.map(f => f.file.split('/').pop())).toEqual(['other-guide.md']);
    });
  });
});

describe('the published guides', () => {
  it('quote only text a walked screen shows, or name it on the unreachable list', () => {
    const allow = JSON.parse(
      readFileSync(join(repoRoot, 'scripts/qa/guide-ui-strings.allowlist.json'), 'utf8')
    ) as Allowlist;
    const json = readFileSync(join(repoRoot, 'docs/user-guides/rendered-text.json'), 'utf8');
    const rendered = (file: string) => {
      const role = guideRole(file);
      return role === undefined ? '' : renderedCorpus(json, role);
    };
    const run = runGuides(join(repoRoot, 'docs/user-guides'), allow, rendered);
    expect([
      ...run.findings.map(f => `${f.file.replace(repoRoot + '/', '')}:${f.line} "${f.text}"`),
      ...run.listProblems,
    ]).toEqual([]);
  });
});
