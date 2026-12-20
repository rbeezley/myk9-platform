import { describe, expect, it } from 'vitest';
import { evaluateReviewGate, runCli, type GateComment } from './review-gate';
import {
  carrySafe,
  COMPARE_FILE_CAP,
  findCarriedHead,
  MAX_CARRY_STEPS,
  patchDisablesTests,
} from './review-gate-carry';

/** Synthetic SHAs and a repo that does not exist; nothing here can reach GitHub. */
const sha = (c: string) => c.repeat(40);
const REVIEWED = sha('1');
const MERGE = sha('2');
const MAIN_TIP = sha('3');
const MAIN_OLD = sha('4');
const REPO = 'o/r';

interface Graph {
  parents: Record<string, string[]>;
  /** Commits that are ancestors of (or equal to) the base branch. */
  inBase: Set<string>;
  /** Files by compare range `<from>...<to>`; a missing range is empty. */
  files: Record<string, string[]>;
  /** Patches by file name for the `@json` change records; absent means an empty patch. */
  patches?: Record<string, string | null>;
  /** Status by file name for the `@json` change records; absent means `modified`. */
  statuses?: Record<string, string>;
  /** Status of the reviewed commit against the head. */
  diffStatus?: string;
  calls: string[][];
}

const RANGE_SINCE_REVIEW = `${REVIEWED}...${MERGE}`;
const RANGE_INCOMING = `${REVIEWED}...${MAIN_OLD}`;
const RANGE_REVIEWED_PR = `main...${REVIEWED}`;

function fakeGraph(overrides: Partial<Graph> = {}): { run: (a: string[]) => string; g: Graph } {
  const g: Graph = {
    parents: { [MERGE]: [REVIEWED, MAIN_OLD] },
    inBase: new Set([MAIN_OLD, MAIN_TIP]),
    files: {
      [RANGE_SINCE_REVIEW]: ['apps/myk9show/scripts/check-bundle-budget.js', 'src/other/main.ts'],
      [RANGE_INCOMING]: ['apps/myk9show/scripts/check-bundle-budget.js', 'src/other/main.ts'],
      [RANGE_REVIEWED_PR]: ['apps/myk9show/src/features/x/Thing.tsx'],
    },
    calls: [],
    ...overrides,
  };
  const run = (args: string[]): string => {
    g.calls.push(args);
    const path = args.find(a => a.startsWith('repos/')) ?? '';
    const commit = /\/commits\/([0-9a-f]{40})$/.exec(path);
    if (commit) return (g.parents[commit[1] ?? ''] ?? []).join('\n');
    const compare = /\/compare\/([^.?]+)\.\.\.([^?]+)/.exec(path);
    if (compare) {
      const from = decodeURIComponent(compare[1] ?? '');
      const to = decodeURIComponent(compare[2] ?? '');
      if (args.some(a => a.includes('@json'))) {
        return (g.files[`${from}...${to}`] ?? [])
          .map(f =>
            JSON.stringify({
              filename: f,
              previous_filename: null,
              status: g.statuses?.[f] ?? 'modified',
              patch: g.patches?.[f] === null ? null : (g.patches?.[f] ?? ''),
            })
          )
          .join('\n');
      }
      if (args.includes('--paginate')) {
        return (g.files[`${from}...${to}`] ?? []).map(f => `${f}\t`).join('\n');
      }
      if (to === 'main') return g.inBase.has(from) ? 'ahead' : 'diverged';
      return g.diffStatus ?? 'ahead';
    }
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  return { run, g };
}

const input = (over: Partial<Parameters<typeof findCarriedHead>[1]> = {}) => ({
  repo: REPO,
  headSha: MERGE,
  baseRefName: 'main',
  reviewedHeads: [REVIEWED.slice(0, 9)],
  hasEvidenceForHead: false,
  changedFiles: ['apps/myk9show/src/features/x/Thing.tsx'],
  renamedFromFiles: [],
  addedFiles: [],
  fileListUnusable: false,
  ...over,
});

describe('findCarriedHead', () => {
  it('carries a review across one merge of the base that leaves the PR files alone', () => {
    const { run } = fakeGraph();
    expect(findCarriedHead(run, input())).toEqual({ from: REVIEWED });
  });

  it('carries across several stacked merges', () => {
    const mid = sha('5');
    const { run } = fakeGraph({
      parents: { [MERGE]: [mid, MAIN_TIP], [mid]: [REVIEWED, MAIN_OLD] },
      files: {
        [`${mid}...${MAIN_TIP}`]: ['src/other/a.ts'],
        [`${REVIEWED}...${MAIN_OLD}`]: ['src/other/b.ts'],
        [`${REVIEWED}...${MERGE}`]: ['src/other/a.ts', 'src/other/b.ts'],
        [RANGE_REVIEWED_PR]: ['apps/myk9show/src/features/x/Thing.tsx'],
      },
    });
    expect(findCarriedHead(run, input())).toEqual({ from: REVIEWED });
  });

  it('never carries when the head already has evidence of its own', () => {
    const { run, g } = fakeGraph();
    expect(findCarriedHead(run, input({ hasEvidenceForHead: true }))).toBeUndefined();
    expect(g.calls).toHaveLength(0);
  });

  it('refuses when the head is a commit of the PR that changes app code', () => {
    const { run, g } = fakeGraph({ parents: { [MERGE]: [REVIEWED] } });
    g.files[RANGE_SINCE_REVIEW] = ['apps/myk9show/src/features/x/Thing.tsx'];
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses a merge whose second parent is not on the base branch', () => {
    const { run } = fakeGraph({ inBase: new Set([MAIN_TIP]) });
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses an octopus merge', () => {
    const { run } = fakeGraph({ parents: { [MERGE]: [REVIEWED, MAIN_OLD, MAIN_TIP] } });
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses when the merge changed a file the PR itself changes', () => {
    const { run } = fakeGraph({
      files: {
        [RANGE_SINCE_REVIEW]: ['apps/myk9show/src/features/x/Thing.tsx'],
        [RANGE_REVIEWED_PR]: ['apps/myk9show/src/features/x/Thing.tsx'],
      },
    });
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses when the merge changed the source of a file the PR renamed', () => {
    const { run, g } = fakeGraph();
    g.files[RANGE_SINCE_REVIEW] = ['src/old-name.ts'];
    expect(findCarriedHead(run, input({ renamedFromFiles: ['src/old-name.ts'] }))).toBeUndefined();
  });

  it('refuses when the reviewed commit is not an ancestor of the head', () => {
    const { run } = fakeGraph({ diffStatus: 'diverged' });
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses a conflict resolved by keeping the PR side over newer base work', () => {
    // The tree since review is unchanged (nothing in the diff), but the base brought in a change
    // to a file the PR owns, and the merge discarded it.
    const { run, g } = fakeGraph();
    g.files[RANGE_SINCE_REVIEW] = [];
    g.files[RANGE_INCOMING] = ['apps/myk9show/src/features/x/Thing.tsx'];
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('refuses when accepting the base removed a reviewed file from the PR', () => {
    // The file no longer differs from main, so it is absent from the PR's current list,
    // but it was in the reviewed PR and the base side changed it.
    const { run, g } = fakeGraph();
    g.files[RANGE_REVIEWED_PR] = ['src/features/dropped.ts'];
    g.files[RANGE_INCOMING] = ['src/features/dropped.ts'];
    g.files[RANGE_SINCE_REVIEW] = ['src/features/dropped.ts'];
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it.each([
    ['the diff since review', RANGE_SINCE_REVIEW],
    ['what the base brought in', RANGE_INCOMING],
    ['the reviewed PR file list', RANGE_REVIEWED_PR],
  ])('refuses when %s reaches the 300-file compare cap', (_label, range) => {
    const full = Array.from({ length: COMPARE_FILE_CAP }, (_, i) => `main/f${i}.ts`);
    const almost = full.slice(1);
    const at = fakeGraph();
    at.g.files[range] = full;
    expect(findCarriedHead(at.run, input())).toBeUndefined();
    const under = fakeGraph();
    under.g.files[range] = almost;
    expect(findCarriedHead(under.run, input())).toEqual({ from: REVIEWED });
  });

  it('refuses when the PR file list is unusable or the base is unknown', () => {
    const { run } = fakeGraph();
    expect(findCarriedHead(run, input({ fileListUnusable: true }))).toBeUndefined();
    expect(findCarriedHead(run, input({ baseRefName: undefined }))).toBeUndefined();
  });

  it('refuses when no reviewed commit is within reach', () => {
    const parents: Record<string, string[]> = {};
    let cur = MERGE;
    for (let i = 0; i <= MAX_CARRY_STEPS; i += 1) {
      const next = sha(((i % 9) + 5).toString(16)).slice(0, 36) + String(1000 + i);
      parents[cur] = [next, MAIN_OLD];
      cur = next;
    }
    const { run } = fakeGraph({ parents });
    expect(findCarriedHead(run, input())).toBeUndefined();
  });

  it('fails closed when GitHub errors', () => {
    const run = () => {
      throw new Error('HTTP 502');
    };
    expect(findCarriedHead(run, input())).toBeUndefined();
  });
});

describe('findCarriedHead over test-only commits (MYK9-3308)', () => {
  const OWN = sha('6');
  const SPEC = 'apps/myk9show/src/test/e2e/isolated/requestBudgets.spec.ts';
  const CLIP = 'apps/myk9show/src/test/e2e/walkthrough/clips/approveEntries.ts';
  const ALLOWANCE = 'apps/myk9show/scripts/bundle-allowances/MYK9-3247.json';
  const APP = 'apps/myk9show/src/features/x/Thing.tsx';
  const ownCommit = (files: string[], over: Partial<Graph> = {}) =>
    fakeGraph({
      parents: { [OWN]: [REVIEWED] },
      files: { [`${REVIEWED}...${OWN}`]: files, [RANGE_REVIEWED_PR]: [APP] },
      ...over,
    });
  const ownInput = (files: string[], addedFiles: string[] = files) =>
    input({ headSha: OWN, changedFiles: [APP, ...files], addedFiles });

  it('carries over a commit that only fixes an e2e spec, a clip and an allowance', () => {
    const files = [SPEC, CLIP, ALLOWANCE];
    const { run } = ownCommit(files);
    expect(findCarriedHead(run, ownInput(files))).toEqual({ from: REVIEWED });
  });

  it('carries over a test-only commit followed by a merge of the base', () => {
    const { run } = fakeGraph({
      parents: { [MERGE]: [OWN, MAIN_OLD], [OWN]: [REVIEWED] },
      files: {
        [`${REVIEWED}...${OWN}`]: [SPEC],
        [`${OWN}...${MAIN_OLD}`]: ['src/other/main.ts'],
        [RANGE_SINCE_REVIEW]: [SPEC, 'src/other/main.ts'],
        [RANGE_REVIEWED_PR]: [APP],
      },
    });
    expect(findCarriedHead(run, input({ changedFiles: [APP, SPEC], addedFiles: [SPEC] }))).toEqual({
      from: REVIEWED,
    });
  });

  it.each([
    ['app code', [SPEC, APP]],
    ['a CI guard test', ['apps/myk9show/src/test/ci/lessonGuards.test.ts']],
    ['a package guard directory', ['packages/replication/src/security/rows.test.ts']],
    ['a source-reading contract test', ['apps/myk9show/src/test/dayOfUndoToast.source.test.ts']],
    ['a review-tooling test', ['scripts/qa/review-gate.test.ts']],
    ['a walkthrough SQL fixture', ['apps/myk9show/src/test/e2e/walkthrough/sql/showDay.sql']],
  ])('refuses a commit of the PR that touches %s', (_label, files) => {
    const { run } = ownCommit(files);
    expect(findCarriedHead(run, ownInput(files))).toBeUndefined();
  });

  it.each([
    ['adds a skip', `+  it.skip('saves', () => {})`],
    ['adds an only', `+  test.only('saves', async () => {})`],
    ['marks a test as failing', `+  it.fails('saves', () => {})`],
    ['deletes a test case', `-  it('saves', () => {\n-    expect(1).toBe(1);\n-  });`],
    ['deletes a multiline test case', `-  it(\n-    'saves',\n-    () => {}\n-  );`],
    ['deletes a parameterized case', `-  it.each([1, 2])(\n-    'saves %i',\n-    () => {}\n-  );`],
    ['skips through an option', `+  it('saves', { skip: true }, () => {})`],
    ['narrows through an option', `+  test('saves', { only: true }, async () => {})`],
    ['marks failing through an option', `+  it('saves', { fails: true }, () => {})`],
  ])('refuses a spec change that %s', (_label, patch) => {
    const { run } = ownCommit([SPEC], { patches: { [SPEC]: patch } });
    expect(findCarriedHead(run, ownInput([SPEC]))).toBeUndefined();
  });

  it('refuses an edit to a test the base already has, which may be a guard', () => {
    const existing = 'apps/myk9show/src/routes/anonymousAccessBoundary.test.ts';
    const { run } = ownCommit([existing]);
    expect(findCarriedHead(run, ownInput([existing], []))).toBeUndefined();
  });

  it('refuses a deleted test file and a change GitHub sent without a patch', () => {
    const removed = ownCommit([SPEC], { statuses: { [SPEC]: 'removed' } });
    expect(findCarriedHead(removed.run, ownInput([SPEC]))).toBeUndefined();
    const noPatch = ownCommit([SPEC], { patches: { [SPEC]: null } });
    expect(findCarriedHead(noPatch.run, ownInput([SPEC]))).toBeUndefined();
  });

  it('still refuses when the base brought in a change to a test the PR touches', () => {
    const { run } = fakeGraph({
      parents: { [MERGE]: [OWN, MAIN_OLD], [OWN]: [REVIEWED] },
      files: {
        [`${REVIEWED}...${OWN}`]: [SPEC],
        [`${OWN}...${MAIN_OLD}`]: [SPEC],
        [RANGE_SINCE_REVIEW]: [SPEC],
        [RANGE_REVIEWED_PR]: [APP],
      },
    });
    expect(
      findCarriedHead(run, input({ changedFiles: [APP, SPEC], addedFiles: [SPEC] }))
    ).toBeUndefined();
  });

  it('names carry-safe paths narrowly', () => {
    const added = (f: string) => carrySafe(f, new Set([f]));
    expect(added('packages/replication/src/sync.test.ts')).toBe(true);
    expect(added('apps/myk9show/src/test/pages/ShowDetailsPage.test.tsx')).toBe(true);
    expect(carrySafe('apps/myk9show/src/test/pages/ShowDetailsPage.test.tsx', new Set())).toBe(
      false
    );
    expect(carrySafe(ALLOWANCE, new Set())).toBe(true);
    expect(carrySafe(CLIP, new Set())).toBe(true);
    expect(added('apps/myk9show/src/test/security/rls.test.ts')).toBe(false);
    expect(added('apps/myk9show/src/test/dayOfUndoToast.source.test.ts')).toBe(false);
    expect(added('apps/myk9show/src/test/e2e-helpers/auth.ts')).toBe(false);
    expect(added('apps/myk9show/src/test/e2e/walkthrough/localStackGuard.ts')).toBe(false);
    expect(added('apps/myk9show/scripts/bundle-allowances/notes.json')).toBe(false);
    expect(added('supabase/tests/entries.test.sql')).toBe(false);
  });

  it('lets a renamed or reworded test through', () => {
    expect(patchDisablesTests(`-  it('saves', () => {\n+  it('saves the form', () => {`)).toBe(
      false
    );
    expect(patchDisablesTests(`+    await page.getByText(/entries/).waitFor();`)).toBe(false);
    expect(patchDisablesTests(`-  it(\n-    'saves',\n+  it(\n+    'saves the form',`)).toBe(false);
  });
});

const clean = (head: string, reviewer = 'codex', verdict = 'no findings') =>
  `Review gate: ${reviewer} reviewed abc1234..${head.slice(0, 9)} — ${verdict}`;
const gateComment = (body: string, updatedAt = '2026-12-17T01:00:00Z'): GateComment => ({
  body,
  createdAt: updatedAt,
  updatedAt,
  author: 'rbeezley',
  authorAssociation: 'OWNER',
});
const FILES = ['apps/myk9show/src/features/x/Thing.tsx'];

describe('evaluateReviewGate with carriedFrom', () => {
  it('counts the earlier clean review and says it was carried', () => {
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: FILES,
      comments: [gateComment(clean(REVIEWED))],
    });
    expect(result.state).toBe('success');
    expect(result.description).toContain('carried from ');
  });

  it('is red without carriedFrom: the review is pinned to the old head', () => {
    const result = evaluateReviewGate({
      headSha: MERGE,
      changedFiles: FILES,
      comments: [gateComment(clean(REVIEWED))],
    });
    expect(result.state).toBe('failure');
  });

  it('lets a later withdrawal on the reviewed head win', () => {
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: FILES,
      comments: [
        gateComment(clean(REVIEWED), '2026-12-17T01:00:00Z'),
        gateComment(clean(REVIEWED, 'codex', '2 findings, 1 open'), '2026-12-17T02:00:00Z'),
      ],
    });
    expect(result.state).toBe('failure');
  });

  it('carries an owner withdrawal so an earlier clean review cannot come back', () => {
    const withdrawal = `Review gate: owner reviewed abc1234..${REVIEWED.slice(0, 9)} — 1 finding, open`;
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: FILES,
      comments: [
        gateComment(clean(REVIEWED), '2026-12-17T01:00:00Z'),
        gateComment(withdrawal, '2026-12-17T02:00:00Z'),
      ],
    });
    expect(result.state).toBe('failure');
  });

  it('never carries a clean fallback review, whose deferred re-review is tracked per SHA', () => {
    const body = [
      `Review gate: fallback reviewed abc1234..${REVIEWED.slice(0, 9)} — 2 lenses, all findings addressed`,
      'Fallback reason: Codex unavailable — limit; agy unavailable — limit',
      'Deferred re-review: MYK9-1',
      'Adversarial subagent review: a',
      'Adversarial subagent review: b',
    ].join('\n');
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: ['docs/user-guides/x.md'],
      comments: [gateComment(body)],
    });
    // The optional-review path on a docs file also succeeds, but only a carried record sets evidence.
    expect(result.evidence).toBeUndefined();
  });

  it('never carries an owner override', () => {
    const body = [
      `Review gate: owner reviewed abc1234..${REVIEWED.slice(0, 9)} — override, floor was independent`,
      'Override reason: convergence stop — test',
      'Deferred re-review: MYK9-1',
    ].join('\n');
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: FILES,
      comments: [gateComment(body)],
    });
    expect(result.state).toBe('failure');
  });

  it('still applies the floor of the head: a lower tier does not carry up', () => {
    const result = evaluateReviewGate({
      headSha: MERGE,
      carriedFrom: REVIEWED,
      changedFiles: ['supabase/migrations/20261217000000_x.sql'],
      comments: [gateComment(clean(REVIEWED, 'none', 'low-risk paths, CI green'))],
    });
    expect(result.state).toBe('failure');
  });
});

describe('runCli carries a review over a merge of main', () => {
  it('posts a success status for the merge head', () => {
    const { run: graph } = fakeGraph();
    const posted: string[][] = [];
    const run = (args: string[]): string => {
      if (args[0] === 'pr' && args[1] === 'view') {
        return JSON.stringify({
          headRefOid: MERGE,
          baseRefName: 'main',
          isDraft: false,
          changedFiles: 1,
        });
      }
      if (args.some(a => a.includes('/pulls/'))) return `${FILES[0]}\n`;
      if (args.some(a => a.includes('/issues/'))) {
        const c = gateComment(clean(REVIEWED));
        return JSON.stringify([
          [
            {
              body: c.body,
              created_at: c.createdAt,
              updated_at: c.updatedAt,
              author_association: 'OWNER',
              user: { login: 'rbeezley' },
            },
          ],
        ]);
      }
      if (args.includes('POST')) {
        posted.push(args);
        return '';
      }
      return graph(args);
    };
    const code = runCli({ PR_NUMBER: '7', REPO } as NodeJS.ProcessEnv, [], run);
    expect(code).toBe(0);
    const fields = posted.flat().join(' ');
    expect(fields).toContain('state=success');
    expect(fields).toContain('carried from ');
  });
});
