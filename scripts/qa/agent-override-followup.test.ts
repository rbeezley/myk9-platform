import { describe, expect, it } from 'vitest';
import { MIN_ROUNDS, followupOverrideRefusal } from './agent-override-followup';
import type { GateComment } from './review-gate';

const sha = (c: string) => c.repeat(40);
const HEAD = sha('a');
const FILES = ['apps/myk9show/src/pages/secretary/EntryFormsTab.tsx'];
const REASON = 'convergence stop — follow-ups: MYK9-9001, MYK9-9002';
const NONE = 'Sensitive: none';

const comment = (body: string, at: string): GateComment => ({
  body,
  createdAt: at,
  updatedAt: at,
  author: 'rbeezley',
  authorAssociation: 'OWNER',
});
/** What a wrapper posts for a finished findings round, then its paired withdrawal. */
const round = (head: string, lines: string[], at: string) => [
  comment(
    `Codex findings for ${head.slice(0, 9)} (not gate evidence):\nCoverage: complete from 1234567aa\n\n${lines.join('\n')}\n`,
    at
  ),
  comment(
    `Review gate: codex reviewed 1234567aa..${head.slice(0, 9)} — ${lines.length} findings, not addressed\nlog sha256: 00\n\n<details><summary>codex verdict</summary>\n\n\`\`\`text\n${lines.join('\n')}\n\`\`\`\n</details>`,
    at.replace(':00Z', ':05Z')
  ),
];
const earlier = round(sha('1'), ['- [P2][code] **Old** — x', NONE], '2026-12-21T01:00:00Z');
const latest = (lines: string[]) => round(HEAD, [...lines, NONE], '2026-12-21T02:00:00Z');
const input = (lines: string[], over: Record<string, unknown> = {}) => ({
  headSha: HEAD,
  reason: REASON,
  deferredReview: 'MYK9-9001',
  files: FILES,
  comments: [...earlier, ...latest(lines)],
  coversPr: () => true,
  ...over,
});
const TWO = ['- [P2][test] **Weak assertion** — x', '- [P3][edge] **Empty list** — y'];

describe('followupOverrideRefusal (MYK9-3347)', () => {
  it('allows test and edge findings after two rounds when each is filed', () => {
    expect(MIN_ROUNDS).toBe(2);
    expect(followupOverrideRefusal(input(TWO))).toBeUndefined();
  });

  it('refuses after a single round', () => {
    const one = input(TWO, { comments: latest(TWO) });
    expect(followupOverrideRefusal(one)).toMatch(/only 1/);
  });

  it('refuses a [code] finding, an untagged finding, or a P1', () => {
    for (const bad of [
      '- [P2][code] **Logic** — x',
      '- [P2] **Untagged** — x',
      '- [P1][test] **Too severe** — x',
    ]) {
      expect(followupOverrideRefusal(input([bad]))).toMatch(/not a P2 or P3 tagged/);
    }
  });

  it('refuses a missing or non-none Sensitive line in any finished round', () => {
    const money = round(sha('1'), ['- [P2][code] x', 'Sensitive: fees'], '2026-12-21T01:00:00Z');
    expect(followupOverrideRefusal(input(TWO, { comments: [...money, ...latest(TWO)] }))).toMatch(
      /Sensitive: none/
    );
  });

  it('refuses when the reason does not name enough filed issues', () => {
    expect(
      followupOverrideRefusal(input(TWO, { reason: 'convergence stop — follow-ups: MYK9-9001' }))
    ).toMatch(/at least 2/);
    expect(followupOverrideRefusal(input(TWO, { reason: 'convergence stop — all minor' }))).toMatch(
      /follow-ups:/
    );
    expect(
      followupOverrideRefusal(
        input(TWO, { reason: 'convergence stop — follow-ups: MYK9-9001, MYK9-9001' })
      )
    ).toMatch(/at least 2/);
  });

  it('refuses when DEFERRED_REVIEW is not one of the filed follow-ups', () => {
    expect(followupOverrideRefusal(input(TWO, { deferredReview: 'MYK9-1' }))).toMatch(
      /DEFERRED_REVIEW/
    );
  });

  it('refuses a sensitive file, an other reason, and a review of another head', () => {
    expect(
      followupOverrideRefusal(input(TWO, { files: ['supabase/migrations/2026_x.sql'] }))
    ).toMatch(/outside everyday/);
    expect(followupOverrideRefusal(input(TWO, { reason: 'Codex unavailable — x' }))).toMatch(
      /convergence stop/
    );
    expect(followupOverrideRefusal(input(TWO, { headSha: sha('b') }))).toMatch(/not of this head/);
  });
});
