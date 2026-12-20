import { describe, expect, it } from 'vitest';
import { MIN_ROUNDS, openFindings, uiOverrideRefusal } from './agent-override-ui';
import type { GateComment } from './review-gate';

const sha = (c: string) => c.repeat(40);
const HEAD = sha('a');
const REASON = 'convergence stop — UI-only findings after round 3';
const UI_FILES = ['apps/myk9show/src/pages/secretary/EntryFormsTab.tsx'];

const comment = (body: string, at: string, association = 'OWNER'): GateComment => ({
  body,
  createdAt: at,
  updatedAt: at,
  author: 'rbeezley',
  authorAssociation: association,
});
const review = (head: string, findings: string[], at: string, reviewer = 'codex') =>
  comment(
    [
      `Review gate: ${reviewer} reviewed 1234567aa..${head.slice(0, 9)} — ${findings.length ? `${findings.length} findings, not addressed` : 'no findings'}`,
      'log sha256: 00',
      '',
      '<details><summary>codex verdict</summary>',
      '',
      '```text',
      ...(findings.length ? findings : ['No actionable defects found.']),
      '```',
      '</details>',
    ].join('\n'),
    at
  );
const earlier = [
  review(sha('1'), ['- [P2][code] **Old** — x'], '2026-12-20T01:00:00Z'),
  review(sha('2'), ['- [P2][ui] **Older** — x'], '2026-12-20T02:00:00Z', 'agy'),
];
const latestUi = review(
  HEAD,
  ['- [P2][ui] **Button wraps** — at 375px', '- [P3][ui] **Copy** — says "form"'],
  '2026-12-20T03:00:00Z'
);
const input = (over: Partial<Parameters<typeof uiOverrideRefusal>[0]> = {}) => ({
  headSha: HEAD,
  reason: REASON,
  files: UI_FILES,
  comments: [...earlier, latestUi],
  ...over,
});

describe('uiOverrideRefusal (MYK9-3309)', () => {
  it('allows a convergence stop when round 3 tagged every open finding [ui]', () => {
    expect(MIN_ROUNDS).toBe(3);
    expect(uiOverrideRefusal(input())).toBeUndefined();
    expect(uiOverrideRefusal(input({ headSha: HEAD.slice(0, 9) }))).toBeUndefined();
  });

  it('refuses before the third round', () => {
    expect(uiOverrideRefusal(input({ comments: [earlier[0]!, latestUi] }))).toMatch(/only 2/);
  });

  it('counts rounds by distinct reviewed heads, not by comments', () => {
    const again = review(sha('1'), ['- [P2][ui] x'], '2026-12-20T01:30:00Z');
    expect(uiOverrideRefusal(input({ comments: [earlier[0]!, again, latestUi] }))).toMatch(
      /only 2/
    );
  });

  it.each([
    ['an untagged finding', '- [P2] **Wraps** — x'],
    ['a [code] finding', '- [P2][code] **Saves twice** — x'],
    ['a P1 tagged ui', '- [P1][ui] **Hidden** — x'],
    ['a parked P1', '- [earlier-round P1] **Old** — x'],
    ['a tag that is not right after the severity', '- [P2] **Wraps** [ui] — x'],
  ])('refuses when the latest review has %s', (_label, bullet) => {
    const latest = review(HEAD, ['- [P2][ui] **Ok** — x', bullet], '2026-12-20T03:00:00Z');
    expect(uiOverrideRefusal(input({ comments: [...earlier, latest] }))).toBeDefined();
  });

  it('ignores pre-existing and parked P2/P3 bullets', () => {
    const latest = review(
      HEAD,
      ['- [P2][ui] **Ok** — x', '- [pre-existing P1] **Old bug** — x', '- [unlikely P3] y'],
      '2026-12-20T03:00:00Z'
    );
    expect(uiOverrideRefusal(input({ comments: [...earlier, latest] }))).toBeUndefined();
  });

  it('refuses when the latest review is of another head, clean, or untrusted', () => {
    const other = review(sha('b'), ['- [P2][ui] x'], '2026-12-20T04:00:00Z');
    expect(uiOverrideRefusal(input({ comments: [...earlier, latestUi, other] }))).toMatch(
      /not of this head/
    );
    const clean = review(HEAD, [], '2026-12-20T04:00:00Z');
    expect(uiOverrideRefusal(input({ comments: [...earlier, latestUi, clean] }))).toMatch(
      /no open findings/
    );
    const stranger = { ...latestUi, authorAssociation: 'NONE' };
    expect(uiOverrideRefusal(input({ comments: [...earlier, stranger] }))).toMatch(/only 2/);
  });

  it.each([
    'supabase/migrations/20261220000000_x.sql',
    'apps/myk9show/src/features/payments/x.ts',
    'apps/myk9show/src/components/entries/EntryFeeLine.tsx',
    'apps/myk9show/src/services/replication/ReplicatedShowsTable.ts',
    'apps/myk9show/src/features/at-show/Board.tsx',
    'apps/myk9show/src/context/auth/useSession.ts',
    'apps/myk9show/src/test/ci/lessonGuards.test.ts',
    'scripts/qa/review-gate.ts',
    'package.json',
    'docs/agents/shared-rules.md',
  ])('refuses a PR that also touches %s', file => {
    expect(uiOverrideRefusal(input({ files: [...UI_FILES, file] }))).toMatch(/outside everyday/);
  });

  it('accepts everyday app source, public assets and docs', () => {
    const files = [
      ...UI_FILES,
      'apps/myk9show/src/pages/secretary/ReportsPage/ReportsTab.test.tsx',
      'apps/myk9show/public/icons/x.svg',
      'docs/user-guides/secretary/reports.md',
    ];
    expect(uiOverrideRefusal(input({ files }))).toBeUndefined();
  });

  it('refuses an empty file list or another reason', () => {
    expect(uiOverrideRefusal(input({ files: [] }))).toBeDefined();
    expect(uiOverrideRefusal(input({ reason: 'Codex unavailable — limit' }))).toMatch(
      /convergence stop/
    );
  });
});

describe('openFindings', () => {
  it('reads the tag right after the severity and counts a repeated block once', () => {
    const body = ['- [P2][ui] a', '- **[P3]**[UI] b', '- [P2] c', '- [P2][ui] a'].join('\n');
    expect(openFindings(body)).toEqual([
      { severity: 2, ui: true },
      { severity: 3, ui: true },
      { severity: 2, ui: false },
    ]);
  });
});
