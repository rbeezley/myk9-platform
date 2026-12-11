// Known-answer tests for the cloud-session stall watcher (MYK9-1602): the pure rule first,
// then the shell loop against a stub `gh` on PATH with a fixed clock.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyComment,
  decide,
  EXIT,
  matchingPrs,
  observe,
  type Observation,
} from './watch-cloud-session.ts';

const MIN = 60;
const T0 = 1_800_000_000;
const SHAS = 'abc1234..def5678';
const gate = (verdict: string) => `Review gate: codex reviewed ${SHAS} — ${verdict}\nlog sha256: x`;

function first(over: Partial<Observation>): Observation {
  return {
    mode: 'first',
    dispatchedAt: T0,
    now: T0,
    branchExists: false,
    readyPr: false,
    headCommitAt: null,
    headSha: null,
    gateComments: [],
    ...over,
  };
}
function fix(over: Partial<Observation>): Observation {
  return first({
    mode: 'fix',
    readyPr: true,
    branchExists: true,
    headSha: 'def5678aaaa',
    headCommitAt: T0 - 20 * MIN,
    gateComments: [{ body: findingsComment(), createdAt: T0, authorAssociation: 'OWNER' }],
    ...over,
  });
}

const OWNER = 'OWNER';
const findingsComment = (who = 'Codex', sha = 'def5678') =>
  `${who} findings for ${sha} (not gate evidence):\nCoverage: complete from abc1234\n\n[P1] bug`;

describe('classifyComment', () => {
  it('reads unresolved verdicts as findings and every clean grammar as clean', () => {
    expect(classifyComment(gate('2 findings'), OWNER)?.kind).toBe('findings');
    expect(classifyComment(gate('withdrawn, [P1] race'), OWNER)?.kind).toBe('findings');
    for (const clean of [
      'no findings',
      '3 findings, all addressed',
      '1 finding, all fixed.',
      '2 lenses, all findings addressed',
      'low-risk paths, CI green',
      'override, floor was independent',
    ]) {
      expect(classifyComment(gate(clean), OWNER)?.kind).toBe('clean');
    }
  });
  it('reads the reviewers own findings comments, naming the reviewed head', () => {
    expect(classifyComment(findingsComment('Codex'), 'MEMBER')).toEqual({
      kind: 'findings',
      reviewedHead: 'def5678',
    });
    expect(classifyComment(findingsComment('Claude'), 'COLLABORATOR')?.kind).toBe('findings');
    expect(classifyComment(gate('2 findings'), OWNER)?.reviewedHead).toBe('def5678');
  });
  it('reads agy findings comments and agy gate lines (MYK9-2326)', () => {
    expect(classifyComment(findingsComment('Agy'), 'OWNER')).toEqual({
      kind: 'findings',
      reviewedHead: 'def5678',
    });
    expect(
      classifyComment(`Review gate: agy reviewed ${SHAS} — no findings\nlog sha256: x`, OWNER)?.kind
    ).toBe('clean');
    expect(
      classifyComment(
        `Review gate: agy reviewed ${SHAS} — 2 findings, not addressed\nlog sha256: x`,
        OWNER
      )?.kind
    ).toBe('findings');
  });
  it('reads fallback gate lines: clean on its lens grammar, a withdrawal as findings', () => {
    const fb = (verdict: string) =>
      `Review gate: fallback reviewed ${SHAS} — ${verdict}\nFallback reason: x`;
    expect(classifyComment(fb('2 lenses, all findings addressed'), OWNER)).toEqual({
      kind: 'clean',
      reviewedHead: 'def5678',
    });
    expect(classifyComment(fb('withdrawn, [P1] race'), OWNER)?.kind).toBe('findings');
  });
  it('ignores untrusted authors and comments that are not review lines', () => {
    expect(classifyComment(findingsComment(), 'NONE')).toBeNull();
    expect(classifyComment(gate('2 findings'), 'CONTRIBUTOR')).toBeNull();
    expect(classifyComment('Thanks\n' + gate('2 findings'), OWNER)).toBeNull();
    expect(classifyComment('Review gate: looks fine to me', OWNER)).toBeNull();
  });
});

describe('matchingPrs', () => {
  const pr = (headRefName: string, body = '') => ({
    number: 1,
    isDraft: false,
    headRefName,
    body,
  });
  it('matches the prefix or a claude/ branch whose body names the issue', () => {
    expect(matchingPrs([], '5')).toEqual([]);
    expect(matchingPrs([pr('claude/myk9-5-x')], '5')).toHaveLength(1);
    expect(matchingPrs([pr('claude/other', 'Fixes MYK9-5')], '5')).toHaveLength(1);
    expect(matchingPrs([pr('claude/other', 'Fixes MYK9-55')], '5')).toEqual([]);
    expect(matchingPrs([pr('feature/x', 'Fixes MYK9-5')], '5')).toEqual([]);
    expect(matchingPrs([pr('claude/myk9-50-x')], '5')).toEqual([]);
  });
  it('ignores a plan branch, even one whose body says Fixes', () => {
    expect(matchingPrs([pr('claude/myk9-5-plan-topic')], '5')).toEqual([]);
    expect(matchingPrs([pr('claude/myk9-5-plan-topic', 'Fixes MYK9-5')], '5')).toEqual([]);
    const impl = pr('claude/myk9-5-impl-abc');
    expect(matchingPrs([pr('claude/myk9-5-plan-topic'), impl], '5')).toEqual([impl]);
  });
});

describe('observe, plan branches', () => {
  const ghWith = (refs: string[], prs: unknown[]) => (args: string[]) =>
    args[0] === 'pr' ? JSON.stringify(prs) : JSON.stringify(refs.map(ref => ({ ref })));
  const plan = 'refs/heads/claude/myk9-5-plan-topic';
  it('a lone plan branch or plan PR is not a push or a ready PR', () => {
    const prs = [
      { number: 1, isDraft: false, headRefName: 'claude/myk9-5-plan-topic', body: 'Fixes MYK9-5' },
    ];
    const o = observe('5', 'first', T0, T0, ghWith([plan], prs));
    expect(o.branchExists).toBe(false);
    expect(o.readyPr).toBe(false);
  });
  it('an implementation branch beside a plan branch still counts', () => {
    const o = observe('5', 'first', T0, T0, ghWith([plan, 'refs/heads/claude/myk9-5-impl-x'], []));
    expect(o.branchExists).toBe(true);
  });
});

describe('takeover ls-remote lookup', () => {
  it('the grep -v leaves exactly the implementation branch beside a plan branch', () => {
    const out = [
      'a\trefs/heads/claude/myk9-5-impl-x',
      'b\trefs/heads/claude/myk9-5-plan-topic',
    ].join('\n');
    const r = spawnSync('grep', ['-v', 'refs/heads/claude/myk9-5-plan-'], { input: out });
    expect(r.stdout.toString().trim().split('\n')).toEqual(['a\trefs/heads/claude/myk9-5-impl-x']);
  });
});

describe('decide, first session', () => {
  it('pushed on time with a ready PR is ok', () => {
    expect(decide(first({ now: T0 + 25 * MIN, branchExists: true, readyPr: true }))).toMatchObject({
      kind: 'ok',
    });
  });
  it('waits before 30 min with no branch, stalls NO_PUSH at 30', () => {
    expect(decide(first({ now: T0 + 29 * MIN }))).toEqual({ kind: 'wait' });
    expect(decide(first({ now: T0 + 30 * MIN }))).toMatchObject({
      kind: 'stall',
      code: EXIT.NO_PUSH,
    });
  });
  it('a pushed branch without a ready PR waits past 30 and stalls NO_READY_PR at 60', () => {
    const pushed = { branchExists: true };
    expect(decide(first({ ...pushed, now: T0 + 45 * MIN }))).toEqual({ kind: 'wait' });
    expect(decide(first({ ...pushed, now: T0 + 60 * MIN }))).toMatchObject({
      kind: 'stall',
      code: EXIT.NO_READY_PR,
    });
  });
});

describe('decide, fix session', () => {
  const comment = (body: string, createdAt: number, authorAssociation = 'OWNER') => ({
    body,
    createdAt,
    authorAssociation,
  });
  it('quiet 10 min after a Codex findings comment stalls QUIET_AFTER_FINDINGS', () => {
    expect(decide(fix({ now: T0 + 9 * MIN }))).toEqual({ kind: 'wait' });
    expect(decide(fix({ now: T0 + 10 * MIN }))).toMatchObject({
      kind: 'stall',
      code: EXIT.QUIET_AFTER_FINDINGS,
    });
  });
  it('the Claude findings form and a Review gate withdrawal start the clock too', () => {
    for (const body of [findingsComment('Claude'), gate('1 findings, not addressed')]) {
      const o = fix({ now: T0 + 11 * MIN, gateComments: [comment(body, T0)] });
      expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
    }
  });
  it('an untrusted findings comment never starts the clock', () => {
    const o = fix({
      now: T0 + 60 * MIN,
      dispatchedAt: T0 + 55 * MIN,
      gateComments: [comment(findingsComment(), T0, 'NONE')],
    });
    expect(decide(o)).toEqual({ kind: 'wait' });
  });
  it('a head that no longer starts with the reviewed SHA is delivery, whatever its commit date', () => {
    expect(
      decide(fix({ now: T0 + 40 * MIN, headSha: '9999999bbbb', headCommitAt: T0 - 3600 }))
    ).toMatchObject({ kind: 'ok' });
  });
  it('a head still starting with the reviewed SHA stays quiet even with a newer commit date', () => {
    const o = fix({ now: T0 + 11 * MIN, headCommitAt: T0 + 5 * MIN });
    expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
  });
  it('the clock starts at the findings, not a later dispatch', () => {
    const o = fix({ dispatchedAt: T0 + 30 * MIN, now: T0 + 31 * MIN });
    expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
  });
  it('a later clean gate supersedes the findings', () => {
    const o = fix({
      now: T0 + 60 * MIN,
      gateComments: [
        comment(findingsComment(), T0),
        comment(gate('2 findings, all addressed'), T0 + 5 * MIN),
      ],
    });
    expect(decide(o)).toMatchObject({ kind: 'ok' });
  });
  it('findings posted after an earlier clean gate still count', () => {
    const o = fix({
      now: T0 + 60 * MIN,
      gateComments: [comment(gate('no findings'), T0 - 5 * MIN), comment(findingsComment(), T0)],
    });
    expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
  });
  it('a clean verdict for an older head does not end the watch while the live head has findings', () => {
    const stale = 'Review gate: codex reviewed 1111111..2222222 — no findings\nlog sha256: x';
    const o = fix({
      now: T0 + 11 * MIN,
      gateComments: [comment(findingsComment(), T0), comment(stale, T0 + 5 * MIN)],
    });
    expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
  });
  it('a clean verdict for the live head after the findings ends the watch (fallback too)', () => {
    const fb = `Review gate: fallback reviewed ${SHAS} — 2 lenses, all findings addressed\nx`;
    const o = fix({
      now: T0 + 11 * MIN,
      gateComments: [comment(findingsComment(), T0), comment(fb, T0 + 5 * MIN)],
    });
    expect(decide(o)).toMatchObject({ kind: 'ok' });
  });
  it('a withdrawal after a clean line for the same head keeps the clock running (fallback)', () => {
    const clean = `Review gate: fallback reviewed ${SHAS} — 2 lenses, all findings addressed\nx`;
    const withdrawn = `Review gate: fallback reviewed ${SHAS} — withdrawn, [P1] race\nx`;
    const o = fix({
      now: T0 + 11 * MIN,
      gateComments: [comment(clean, T0 - 5 * MIN), comment(withdrawn, T0)],
    });
    expect(decide(o)).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
  });
  it('the withdrawal that started the watch stays the baseline when a stale clean arrives later', () => {
    const withdrawn = `Review gate: codex reviewed ${SHAS} — withdrawn, [P1] race\nx`;
    const stale = 'Review gate: codex reviewed 1111111..2222222 — no findings\nx';
    const o = fix({
      headSha: '9999999bbbb',
      now: T0 + 11 * MIN,
      gateComments: [comment(withdrawn, T0), comment(stale, T0 + 5 * MIN)],
    });
    // The head moved off the withdrawn head: delivery, judged against the withdrawal.
    expect(decide(o)).toMatchObject({ kind: 'ok', reason: 'a new head landed after the findings' });
  });
  it('with no findings comment the dispatch time starts the clock; never a usage exit', () => {
    const o = fix({ gateComments: [], now: T0 + 9 * MIN });
    expect(decide(o)).toEqual({ kind: 'wait' });
    expect(decide({ ...o, now: T0 + 10 * MIN })).toMatchObject({ code: EXIT.QUIET_AFTER_FINDINGS });
    expect(decide({ ...o, headCommitAt: T0 + 60 })).toMatchObject({ kind: 'ok' });
  });
});

const SCRIPT = join(process.cwd(), 'scripts/cloud/watch-cloud-session.sh');

type World = {
  prs?: unknown[];
  refs?: unknown[];
  view?: unknown;
  commentPages?: unknown[][];
  ghFails?: boolean;
};

function runScript(world: World, args: string[], nowOffsetMin: number, cwd = process.cwd()) {
  const dir = mkdtempSync(join(tmpdir(), 'watch-cloud-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(dir, 'prs.json'), JSON.stringify(world.prs ?? []));
  writeFileSync(join(dir, 'refs.json'), JSON.stringify(world.refs ?? []));
  writeFileSync(
    join(dir, 'view.json'),
    JSON.stringify(world.view ?? { comments: [], commits: [] })
  );
  const viewComments = (world.view as { comments?: unknown } | undefined)?.comments;
  // The REST comment list, one file per page; the stub serves the page named in the URL.
  const pages: unknown[][] = world.commentPages ?? [
    Array.isArray(viewComments)
      ? viewComments.map(
          (c: {
            body: string;
            createdAt: string;
            updatedAt?: string;
            authorAssociation: string;
          }) => ({
            body: c.body,
            created_at: c.createdAt,
            updated_at: c.updatedAt ?? c.createdAt,
            author_association: c.authorAssociation,
          })
        )
      : [],
  ];
  pages.forEach((rows, n) =>
    writeFileSync(join(dir, `comments-${n + 1}.json`), JSON.stringify(rows))
  );
  writeFileSync(
    join(bin, 'gh'),
    [
      '#!/usr/bin/env bash',
      '[ -n "$GH_FAILS" ] && { echo "gh: network down" >&2; exit 1; }',
      'case "$1" in',
      '  pr) if [ "$2" = list ]; then cat "$WORLD/prs.json"; else cat "$WORLD/view.json"; fi ;;',
      '  api) case "$2" in *issues/*) p="${2##*page=}"; cat "$WORLD/comments-$p.json" 2>/dev/null || echo "[]" ;; *) cat "$WORLD/refs.json" ;; esac ;;',
      'esac',
      '',
    ].join('\n')
  );
  chmodSync(join(bin, 'gh'), 0o755);
  return spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd,
    env: {
      ...process.env,
      PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
      WORLD: dir,
      WATCH_NOW_S: String(T0 + nowOffsetMin * MIN),
      WATCH_POLL_S: '1',
      ...(world.ghFails ? { GH_FAILS: '1' } : {}),
    },
    timeout: 60_000,
  });
}

describe('watch-cloud-session.sh', () => {
  const pr = {
    number: 7,
    isDraft: false,
    headRefName: 'claude/myk9-9-thing-abc',
    headRefOid: 'def5678aaaa',
    body: '',
  };
  const iso = (s: number) => new Date(s * 1000).toISOString();
  const findingsView = (commitAt: number) => ({
    comments: [{ body: findingsComment(), createdAt: iso(T0), authorAssociation: 'OWNER' }],
    commits: [{ committedDate: iso(commitAt) }],
  });
  it('exits 0 for a ready PR seen on time', () => {
    const r = runScript({ prs: [pr], refs: [{}] }, ['9', 'first', String(T0)], 25);
    expect(r.status).toBe(EXIT.OK);
  });
  it('exits 10 when nothing was pushed within 30 min', () => {
    const r = runScript({}, ['9', 'first', String(T0)], 31);
    expect(r.status).toBe(EXIT.NO_PUSH);
    expect(r.stdout).toContain('WATCH_STALL=');
  });
  it('exits 11 when a branch exists but no ready PR within 60 min', () => {
    const r = runScript({ refs: [{}] }, ['9', 'first', iso(T0)], 61);
    expect(r.status).toBe(EXIT.NO_READY_PR);
  });
  it('exits 12 when the head is unchanged 10 min after a findings comment', () => {
    const world = { prs: [pr], refs: [{}], view: findingsView(T0 - 3600) };
    expect(runScript(world, ['9', 'fix', String(T0)], 11).status).toBe(EXIT.QUIET_AFTER_FINDINGS);
  });
  it('exits 0 when the PR head moved off the reviewed SHA', () => {
    const moved = { ...pr, headRefOid: '9999999bbbb' };
    const world = { prs: [moved], refs: [{}], view: findingsView(T0 - 3600) };
    expect(runScript(world, ['9', 'fix', String(T0)], 30).status).toBe(EXIT.OK);
  });
  it('an edited older comment that now withdraws approval is seen (ordered by updated_at)', () => {
    const clean = `Review gate: codex reviewed ${SHAS} — no findings\nx`;
    const edited = `Review gate: codex reviewed ${SHAS} — withdrawn, [P1] race\nx`;
    // Created BEFORE the clean line, edited AFTER it: only updated_at orders it correctly.
    const view = {
      comments: [
        {
          body: edited,
          createdAt: iso(T0 - 1200),
          updatedAt: iso(T0),
          authorAssociation: 'OWNER',
        },
        { body: clean, createdAt: iso(T0 - 600), authorAssociation: 'OWNER' },
      ],
      commits: [{ committedDate: iso(T0 - 3600) }],
    };
    const r = runScript({ prs: [pr], refs: [{}], view }, ['9', 'fix', String(T0)], 11);
    expect(r.status).toBe(EXIT.QUIET_AFTER_FINDINGS);
  });
  it('reads every page of comments, so findings past the first 100 count', () => {
    const row = (body: string, at: number) => ({
      body,
      created_at: iso(at),
      updated_at: iso(at),
      author_association: 'OWNER',
    });
    const filler = Array.from({ length: 100 }, () => row('chatter', T0 - 3000));
    const clean = row(`Review gate: codex reviewed ${SHAS} — no findings\nx`, T0 - 600);
    const findings = row(findingsComment(), T0);
    const world = {
      prs: [pr],
      refs: [{}],
      view: { comments: [], commits: [{ committedDate: iso(T0 - 3600) }] },
      commentPages: [[clean, ...filler.slice(1)], [findings]],
    };
    expect(runScript(world, ['9', 'fix', String(T0)], 11).status).toBe(EXIT.QUIET_AFTER_FINDINGS);
  });
  it('works from a subdirectory', () => {
    const r = runScript({}, ['9', 'first', String(T0)], 31, join(process.cwd(), 'scripts'));
    expect(r.status).toBe(EXIT.NO_PUSH);
  });
  it('exits 3, never a stall code, when gh fails', () => {
    const r = runScript({ ghFails: true }, ['9', 'first', String(T0)], 90);
    expect(r.status).toBe(EXIT.GH_UNREACHABLE);
    expect(r.stderr).toContain('not a stall verdict');
  });
  it('exits 2 on bad arguments', () => {
    expect(runScript({}, ['x', 'first', String(T0)], 1).status).toBe(EXIT.USAGE);
    expect(runScript({}, ['9', 'later', String(T0)], 1).status).toBe(EXIT.USAGE);
  });
  it('a checker crash is exit 3, never a stall or a loop', () => {
    const world = { prs: [pr], refs: [{}], view: { comments: null, commits: null } };
    const r = runScript(world, ['9', 'fix', String(T0)], 30);
    expect(r.status).toBe(EXIT.GH_UNREACHABLE);
    expect(r.stderr).toContain('not a stall verdict');
  });
});
