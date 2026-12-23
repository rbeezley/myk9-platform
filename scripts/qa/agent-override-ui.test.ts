import { describe, expect, it } from 'vitest';
import { MIN_ROUNDS, canonicalFindings, roundChain, uiOverrideRefusal } from './agent-override-ui';
import type { GateComment } from './review-gate';

const sha = (c: string) => c.repeat(40);
const HEAD = sha('a');
const REASON = 'convergence stop — UI-only findings after round 3';
const UI_FILES = ['apps/myk9show/src/pages/secretary/EntryFormsTab.tsx'];
const SENSITIVE_NONE = 'Sensitive: none';

const comment = (body: string, at: string, association = 'OWNER'): GateComment => ({
  body,
  createdAt: at,
  updatedAt: at,
  author: 'rbeezley',
  authorAssociation: association,
});
/** The findings comment codex-review.sh / agy-review.sh post; `finished` writes the coverage line. */
const findings = (
  head: string,
  lines: string[],
  at: string,
  { reviewer = 'Codex', finished = true } = {}
) =>
  comment(
    `${reviewer} findings for ${head.slice(0, 9)} (not gate evidence):\n${finished ? 'Coverage: complete from 1234567aa' : ''}\n\n${lines.join('\n')}\n`,
    at
  );
const gateLine = (head: string, verdict: string, at: string, details = '', coverage = false) =>
  comment(
    `Review gate: codex reviewed 1234567aa..${head.slice(0, 9)} — ${verdict}\n${coverage ? 'Coverage: complete from 1234567aa' : 'log sha256: 00'}\n\n<details><summary>codex verdict</summary>\n\n\`\`\`text\n${details}\n\`\`\`\n</details>`,
    at
  );
/** What a wrapper really posts for a findings round: the findings comment, then its withdrawal. */
const round = (
  head: string,
  lines: string[],
  at: string,
  opts: { reviewer?: string; finished?: boolean } = {}
) => [
  findings(head, lines, at, opts),
  {
    ...gateLine(head, `${lines.length} findings, not addressed`, at, lines.join('\n')),
    body: gateLine(
      head,
      `${lines.length} findings, not addressed`,
      at,
      lines.join('\n')
    ).body.replace(
      'Review gate: codex',
      `Review gate: ${(opts.reviewer ?? 'Codex').toLowerCase()}`
    ),
    createdAt: at.replace(':00Z', ':05Z'),
    updatedAt: at.replace(':00Z', ':05Z'),
  },
];
const earlier = [
  ...round(sha('1'), ['- [P2][code] **Old** — x', SENSITIVE_NONE], '2026-12-20T01:00:00Z'),
  ...round(sha('2'), ['- [P2][ui] **Older** — x', SENSITIVE_NONE], '2026-12-20T02:00:00Z', {
    reviewer: 'Agy',
  }),
];
const latestUi = round(
  HEAD,
  ['- [P2][ui] **Button wraps** — at 375px', '- [P3][ui] **Copy** — says "form"', SENSITIVE_NONE],
  '2026-12-20T03:00:00Z'
);
const input = (over: Partial<Parameters<typeof uiOverrideRefusal>[0]> = {}) => ({
  headSha: HEAD,
  reason: REASON,
  files: UI_FILES,
  comments: [...earlier, ...latestUi],
  coversPr: (from: string) => from === '1234567aa',
  ...over,
});
const withLatest = (lines: string[]) =>
  input({ comments: [...earlier, ...round(HEAD, lines, '2026-12-20T03:00:00Z')] });

describe('uiOverrideRefusal (MYK9-3309)', () => {
  it('allows a convergence stop when round 3 tagged every open finding [ui]', () => {
    expect(MIN_ROUNDS).toBe(3);
    expect(uiOverrideRefusal(input())).toBeUndefined();
    expect(uiOverrideRefusal(input({ headSha: HEAD.slice(0, 9) }))).toBeUndefined();
  });

  it('refuses before the third finished round', () => {
    const two = [...earlier.slice(0, 2), ...latestUi];
    expect(uiOverrideRefusal(input({ comments: two }))).toMatch(/only 2/);
  });

  it('counts rounds by distinct reviewed heads, not by comments', () => {
    const again = round(sha('1'), ['- [P2][ui] x', SENSITIVE_NONE], '2026-12-20T01:30:00Z');
    expect(
      uiOverrideRefusal(input({ comments: [...earlier.slice(0, 2), ...again, ...latestUi] }))
    ).toMatch(/only 2/);
  });

  it('does not count a review that did not finish, even with findings', () => {
    const aborted = round(sha('2'), ['- [P2][ui] x', SENSITIVE_NONE], '2026-12-20T02:00:00Z', {
      finished: false,
    });
    expect(
      uiOverrideRefusal(input({ comments: [...earlier.slice(0, 2), ...aborted, ...latestUi] }))
    ).toMatch(/only 2/);
    const abortedLatest = round(HEAD, ['- [P2][ui] x', SENSITIVE_NONE], '2026-12-20T04:00:00Z', {
      finished: false,
    });
    expect(
      uiOverrideRefusal(input({ comments: [...earlier, ...latestUi, ...abortedLatest] }))
    ).toMatch(/not a finished findings round/);
  });

  it('refuses when a gate line that is not the paired withdrawal follows the findings', () => {
    const lone = gateLine(HEAD, '1 findings, not addressed', '2026-12-20T03:30:00Z');
    expect(uiOverrideRefusal(input({ comments: [...earlier, ...latestUi, lone] }))).toMatch(
      /not a finished findings round/
    );
    const clean = gateLine(
      HEAD,
      'no findings',
      '2026-12-20T03:30:00Z',
      `ok\n${SENSITIVE_NONE}`,
      true
    );
    expect(uiOverrideRefusal(input({ comments: [...earlier, ...latestUi, clean] }))).toMatch(
      /not a finished findings round/
    );
  });

  it('keeps a sensitive area an earlier round reported, even when later rounds say none', () => {
    const money = round(
      sha('1'),
      ['- [P2][code] **Fee rounding** — x', 'Sensitive: fees'],
      '2026-12-20T01:00:00Z'
    );
    expect(
      uiOverrideRefusal(input({ comments: [...money, ...earlier.slice(2), ...latestUi] }))
    ).toMatch(/not every finished review/);
  });

  it('counts a finished clean round, and needs its Sensitive line too', () => {
    const cleanNone = gateLine(
      sha('3'),
      'no findings',
      '2026-12-20T02:30:00Z',
      `No actionable defects found.\n\n${SENSITIVE_NONE}`,
      true
    );
    const two = [...earlier.slice(0, 2), cleanNone, ...latestUi];
    expect(uiOverrideRefusal(input({ comments: two }))).toBeUndefined();
    const cleanBare = gateLine(
      sha('3'),
      'no findings',
      '2026-12-20T02:30:00Z',
      'No actionable defects found.',
      true
    );
    expect(
      uiOverrideRefusal(input({ comments: [...earlier.slice(0, 2), cleanBare, ...latestUi] }))
    ).toMatch(/not every finished review/);
  });

  it.each([
    ['an untagged finding', '- [P2] **Wraps** — x'],
    ['a [code] finding', '- [P2][code] **Saves twice** — x'],
    ['a P1 tagged ui', '- [P1][ui] **Hidden** — x'],
    ['a parked P1', '- [earlier-round P1] **Old** — x'],
    ['a tag that is not right after the severity', '- [P2] **Wraps** [ui] — x'],
    ['a location-first finding', '- `src/a.tsx:3` — [P1] **Saves twice** — x'],
    ['a nested finding', '  * - [P1] **Hidden** — x'],
    ['a bold-severity untagged finding', '- **[P2]** **Wraps** — x'],
    ['a star-bullet finding', '* [P1][code] **Saves twice** — x'],
    ['a numbered finding', '1. [P2][code] **Saves twice** — x'],
  ])('refuses when the latest review has %s', (_label, bullet) => {
    expect(
      uiOverrideRefusal(withLatest(['- [P2][ui] **Ok** — x', bullet, SENSITIVE_NONE]))
    ).toMatch(/not a P2 or P3 tagged \[ui\]/);
  });

  it('refuses findings reported as a JSON array', () => {
    const json =
      '```json\n[{"file":"a.ts","line":1,"summary":"saves twice","failure_scenario":"x"}]\n```';
    expect(uiOverrideRefusal(withLatest(['- [P2][ui] **Ok** — x', json, SENSITIVE_NONE]))).toMatch(
      /JSON/
    );
  });

  it.each([
    ['no Sensitive line', ['- [P2][ui] **Ok** — x']],
    ['a sensitive area', ['- [P2][ui] **Ok** — x', 'Sensitive: refunds']],
    ['a none and an area', ['- [P2][ui] **Ok** — x', SENSITIVE_NONE, 'Sensitive: sign-in']],
  ])('refuses when the latest review has %s', (_label, lines) => {
    expect(uiOverrideRefusal(withLatest(lines))).toMatch(/Sensitive: none/);
  });

  it('ignores pre-existing and parked P2/P3 bullets', () => {
    expect(
      uiOverrideRefusal(
        withLatest([
          '- [P2][ui] **Ok** — x',
          '- [pre-existing P1] **Old bug** — x',
          '- [unlikely P3] y',
          SENSITIVE_NONE,
        ])
      )
    ).toBeUndefined();
  });

  it('refuses when the latest review is of another head, lists nothing, or is untrusted', () => {
    const other = round(sha('b'), ['- [P2][ui] x', SENSITIVE_NONE], '2026-12-20T04:00:00Z');
    expect(uiOverrideRefusal(input({ comments: [...earlier, ...latestUi, ...other] }))).toMatch(
      /not of this head/
    );
    expect(uiOverrideRefusal(withLatest([SENSITIVE_NONE]))).toMatch(/no open findings/);
    const stranger = latestUi.map(c => ({ ...c, authorAssociation: 'NONE' }));
    expect(uiOverrideRefusal(input({ comments: [...earlier, ...stranger] }))).toMatch(/only 2/);
  });

  it.each([
    'supabase/migrations/20261220000000_x.sql',
    'apps/myk9show/src/features/payments/x.ts',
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

  it.each([
    // Sensitive files a name list would have to know about (Codex, PR 5543 rounds 1 and 3).
    ['apps/myk9show/src/pages/SmartSignInPage.tsx', 'Sensitive: sign-in'],
    ['apps/myk9show/src/components/shows/useRefundEntryForms.ts', 'Sensitive: refunds'],
    ['apps/myk9show/src/components/cart/CartSummary.tsx', 'Sensitive: fees'],
    [
      'apps/myk9show/src/components/security/TurnstileChallenge.tsx',
      'Sensitive: security (CAPTCHA)',
    ],
  ])('leaves %s to the reviewer, who refuses it with %s', (file, line) => {
    const files = [...UI_FILES, file];
    expect(uiOverrideRefusal(input({ files }))).toBeUndefined();
    const flagged = round(sha('1'), ['- [P2][code] **x** — y', line], '2026-12-20T01:00:00Z');
    expect(
      uiOverrideRefusal(input({ files, comments: [...flagged, ...earlier.slice(2), ...latestUi] }))
    ).toMatch(/not every finished review/);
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

  it('refuses (fails closed) when the canonical finding count cannot run', () => {
    const findingsOf = () => {
      throw new Error('node missing');
    };
    expect(() => uiOverrideRefusal(input({ findingsOf }))).toThrow(/node missing/);
  });
});

describe('uiOverrideRefusal: gaps from the MYK9-3311 re-review', () => {
  it('refuses when the latest review started after the PR merge base', () => {
    expect(uiOverrideRefusal(input({ coversPr: () => false }))).toMatch(/merge base/);
  });

  it('refuses after a comment is edited, and keeps posting order', () => {
    const [first, ...rest] = [...earlier, ...latestUi];
    const edited = [...rest, { ...first!, updatedAt: '2026-12-20T09:00:00Z' }];
    expect(uiOverrideRefusal(input({ comments: edited }))).toMatch(/edited/);
    expect(roundChain(edited)[0]!.head).toBe(sha('1').slice(0, 9));
  });

  it('refuses when an edit hid a review behind a new first line', () => {
    const money = findings(sha('3'), ['- [P2][code] x', 'Sensitive: fees'], '2026-12-20T00:30:00Z');
    const hidden = {
      ...money,
      body: `Superseded.\n${money.body}`,
      updatedAt: '2026-12-20T09:00:00Z',
    };
    expect(uiOverrideRefusal(input({ comments: [hidden, ...earlier, ...latestUi] }))).toMatch(
      /edited/
    );
  });

  it.each(['- Sensitive: refunds', '> Sensitive: fees', 'Correction, Sensitive: sign-in'])(
    'counts a second declaration written as %s',
    line => {
      expect(uiOverrideRefusal(withLatest(['- [P2][ui] x', SENSITIVE_NONE, line]))).toMatch(
        /Sensitive: none/
      );
    }
  );

  it('refuses two findings on one line', () => {
    const two = '- [P2][ui] **Button wraps** — [P1][code] Submission saves twice';
    expect(uiOverrideRefusal(withLatest([two, SENSITIVE_NONE]))).toMatch(/one per line/);
  });
});

describe('canonicalFindings', () => {
  it('returns exactly the lines review-verdict.sh counts as findings', () => {
    const body = [
      'Intro prose mentioning [P1] is not a finding.',
      '- [P2][ui] a',
      '- **[P3]**[ui] b',
      '- `x.ts:1` — [P1] c',
      '- [pre-existing P1] d',
      '- [unlikely P3] e',
      SENSITIVE_NONE,
    ].join('\n');
    expect(canonicalFindings(body)).toEqual({
      lines: ['- [P2][ui] a', '- **[P3]**[ui] b', '- `x.ts:1` — [P1] c'],
      json: 0,
    });
  });
});
