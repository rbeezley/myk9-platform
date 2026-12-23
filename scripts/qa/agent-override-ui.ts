#!/usr/bin/env -S node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON
/**
 * The second route for an AGENT's convergence-stop override (MYK9-3309).
 *
 * agent-override-scope.ts lets an agent override only a PR whose every file is
 * on a tiny everyday allowlist (docs, styles, assets, public). Richard
 * (2026-12-20) added a route for UI redesigns, which kept needing round after
 * round: after the third finished Codex or agy round, an agent may override a
 * convergence stop when EVERY open finding of the latest review of this exact
 * head is tagged `[ui]` by the reviewer (the review contract in codex-review.sh
 * defines the tag), and every file is everyday app source or docs: no money,
 * migration, security, authorization, ringside, offline-data or review-tooling
 * file (UI_ROUTE_EXCLUDED). The tag is the main limit; the file rule is a second
 * one, so a reviewer's mistag cannot reach the most sensitive code.
 *
 * The reviewer decides what is UI, never the agent: the tags, and a
 * `Sensitive: none` line saying the diff touches no money, sign-in, ringside,
 * migration or offline-data code, are read from the reviewer's own findings
 * comment, which only a finished review writes with its coverage line. Every
 * line review-verdict.sh counts as a finding must be a tag-first P2/P3 `[ui]`.
 * Any doubt refuses (fail closed): an untagged, `[code]`, location-first or JSON
 * finding, a P0 or P1, a missing or non-`none` Sensitive line, an unfinished or
 * missing latest round, fewer than three finished rounds, a latest round whose
 * coverage starts after the PR's merge base, any edited trusted comment, or an
 * unreadable comment list.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONVERGENCE_REASON } from './agent-override-scope.ts';
import { PHONE_WALK_PATHS, walkMatches } from './phone-walk.ts';
import { INDEPENDENT_PATTERNS } from './review-tier.ts';
import { commentTrusted, flattenPages, type GateComment } from './review-gate.ts';

/** Where every file of a UI-route PR must sit: app source, app public assets, or docs. */
const UI_ROUTE_FILES = /^apps\/[^/]+\/(src|public)\/|^docs\/(?!agents\/)/;
/**
 * Hard guardrails: never on the UI route, whatever the reviewer says. The review
 * tier's guardrail list (INDEPENDENT_PATTERNS: workflows, scripts/qa, edge
 * functions, migrations, packages/replication, rls/grants, auth/rbac/roles/
 * permissions folders, stripe/payout/refund/checkout/payments folders), the
 * ringside and check-in desk surfaces (phone-walk.ts), offline-data folders and
 * the guard test suites.
 *
 * File NAMES are deliberately not matched (Richard, 2026-12-20, after three Codex
 * rounds each found another sensitive name a keyword list missed, the same
 * lesson as PR 5107). Everything else is ruled out by the reviewer, who reads the
 * diff: every finished round must say `Sensitive: none` (see attestsNone).
 */
const UI_ROUTE_EXCLUDED: readonly RegExp[] = [
  /(^|\/)replication\//i, // offline show-day data
  /^apps\/[^/]+\/src\/test\/(ci|security|rbac|database|architecture)\//, // guard suites
];

/** Files that keep a PR off the UI-only route. */
export function uiRouteExcludedFiles(files: readonly string[]): string[] {
  const ringside = new Set(walkMatches(files, PHONE_WALK_PATHS));
  return files.filter(
    f =>
      !UI_ROUTE_FILES.test(f) ||
      ringside.has(f) ||
      INDEPENDENT_PATTERNS.some(p => p.test(f)) ||
      UI_ROUTE_EXCLUDED.some(p => p.test(f))
  );
}

/** Finished reviewer rounds before an agent may override on its own. */
export const MIN_ROUNDS = 3;

/**
 * One Codex/agy record on the PR, read from the comments the review wrappers post
 * (MYK9-3309 restructure after Codex round 2: one parser, one chain, rules on top).
 *
 * - `findings`: the `Codex|Agy findings for <head> (not gate evidence):` comment.
 *   Its line 2 is `Coverage: complete from <sha>` ONLY when the review finished
 *   (review_finished in codex-review.sh / agy-review.sh); an aborted review that
 *   still reported findings leaves it empty.
 * - `gate`: a `Review gate: codex|agy reviewed <a>..<head> — <verdict>` line. Its
 *   line 2 carries the same coverage claim only for a finished CLEAN round; a
 *   withdrawal (`N findings, not addressed`) never carries one. Every findings
 *   comment is followed by such a withdrawal, which belongs to it.
 */
interface RoundRecord {
  kind: 'findings' | 'gate';
  reviewer: string;
  head: string;
  finished: boolean;
  /** Where the finished review's coverage starts (line 2), when it says. */
  from?: string;
  withdrawal: boolean;
  /** The reviewer's verdict text (for a gate line, its <details> block). */
  verdict: string;
}

const FINDINGS_HEAD = /^(Codex|Agy) findings for ([0-9a-f]{7,40}) \(not gate evidence\):$/;
const GATE_HEAD = /^Review gate: (codex|agy) reviewed [0-9a-f]{7,40}\.\.([0-9a-f]{7,40}) — (.*)$/;
const COVERAGE = /^Coverage: complete from ([0-9a-f]{7,40})$/;
const WITHDRAWAL = /^\d+ findings?, not addressed$/;
const DETAILS_VERDICT = /```text\n([\s\S]*?)\n```/;

function roundRecord({ body }: GateComment): RoundRecord | undefined {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const from = COVERAGE.exec(lines[1] ?? '')?.[1];
  const finished = from !== undefined;
  const f = FINDINGS_HEAD.exec(lines[0] ?? '');
  if (f) {
    const verdict = lines.slice(2).join('\n');
    return {
      kind: 'findings',
      reviewer: f[1]!.toLowerCase(),
      head: f[2]!,
      finished,
      from,
      withdrawal: false,
      verdict,
    };
  }
  const g = GATE_HEAD.exec(lines[0] ?? '');
  if (g) {
    const verdict = DETAILS_VERDICT.exec(body.replace(/\r\n/g, '\n'))?.[1] ?? '';
    return {
      kind: 'gate',
      reviewer: g[1]!,
      head: g[2]!,
      finished,
      from,
      withdrawal: WITHDRAWAL.test(g[3]!.trim()),
      verdict,
    };
  }
  return undefined;
}

export const sameSha = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/**
 * The PR's Codex/agy records in the order they were POSTED, from trusted comments
 * only, with each wrapper's paired withdrawal (same reviewer and head, right after
 * its findings comment) folded into that findings comment.
 */
export function roundChain(comments: readonly GateComment[]): RoundRecord[] {
  const records = comments
    .filter(commentTrusted)
    .slice()
    .sort((x, y) => x.createdAt.localeCompare(y.createdAt))
    .map(roundRecord)
    .filter((r): r is RoundRecord => r !== undefined);
  return records.filter((r, i) => {
    const prev = records[i - 1];
    const paired =
      r.kind === 'gate' &&
      r.withdrawal &&
      prev?.kind === 'findings' &&
      prev.reviewer === r.reviewer &&
      sameSha(prev.head, r.head);
    return !paired;
  });
}

/**
 * The reviewer's scope attestation (review contract in codex-review.sh): a line
 * `Sensitive: none` says the code the round read touches no money, sign-in or
 * authorization, ringside, scoring or check-in, migration or offline show-day data.
 * Later rounds read only a fix range, so EVERY finished round must attest it: a
 * money change round 1 flagged keeps the PR off the route for good.
 */
// Anywhere on a line: a second declaration behind a list marker or in prose counts,
// and only the exact contract line reads as none.
const SENSITIVE_LINE = /Sensitive[*_`]*\s*:/i;
const SENSITIVE_NONE = /^\s*(?:\*\*)?Sensitive:(?:\*\*)?\s*none\.?\s*$/i;
export function attestsNone(verdict: string): boolean {
  const lines = verdict.split('\n').filter(l => SENSITIVE_LINE.test(l));
  return lines.length > 0 && lines.every(l => SENSITIVE_NONE.test(l));
}

/**
 * The ONLY finding shape the route accepts: tag-first, P2 or P3, then `[ui]`,
 * at the start of a canonical finding bullet. Every line review-verdict.sh counts
 * as a finding must match it, so a location-first, nested, parked-P1 or untagged
 * finding refuses instead of being skipped.
 */
const UI_FINDING = /^\s*([-*]\s*)*- (\*\*)?\[P[23]\](\*\*)?\[ui\]/;

/** A bare severity tag anywhere on a line; `[pre-existing P1]` and `[unlikely P3]` are not bare. */
const SEVERITY_TAG = /\[P[0-9]\]/g;

const VERDICT_SH = resolve(import.meta.dirname, 'review-verdict.sh');

/**
 * The lines review-verdict.sh's REVIEW_FINDING_BULLET counts as findings, and its
 * JSON finding count: the canonical grammar, run, not copied. Throws (fail closed)
 * when the JSON parser could not run.
 */
export function canonicalFindings(body: string): { lines: string[]; json: number } {
  const out = execFileSync(
    'bash',
    [
      '-c',
      'source "$1"; printf "%s\\n" "$2" | grep -E "$REVIEW_FINDING_BULLET" || true; printf "\\x1e"; review_json_finding_count "$2"',
      'canonical-findings',
      VERDICT_SH,
      body,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  const [bullets = '', json = ''] = out.split('\x1e');
  const n = Number(json.trim());
  if (json.trim() === '' || !Number.isInteger(n))
    throw new Error('JSON findings could not be counted');
  return { lines: bullets.split('\n').filter(l => l.trim() !== ''), json: n };
}

export interface OverrideRouteInput {
  /** 7-40 hex: the head the override is for. */
  headSha: string;
  reason: string;
  files: readonly string[];
  comments: readonly GateComment[];
  /** True when `from` is the PR's merge base or an ancestor of it (see coverageCheck). */
  coversPr: (from: string) => boolean;
  /** Injectable for tests; defaults to running review-verdict.sh. */
  findingsOf?: (body: string) => { lines: string[]; json: number };
}

/**
 * The rules both finding-tag routes share: a convergence stop on everyday files,
 * enough finished rounds, a latest finished findings round of this head that read
 * the whole PR, and every open finding matching `finding`, one per line.
 */
export function openFindings(
  input: OverrideRouteInput,
  route: { name: string; minRounds: number; finding: RegExp; shape: string }
): { refusal: string } | { count: number } {
  const refuse = (refusal: string) => ({ refusal });
  const head = input.headSha.toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(head)) return refuse('the head is not a commit SHA');
  if (!CONVERGENCE_REASON.test(input.reason)) {
    return refuse(`only a "convergence stop — ..." override can take the ${route.name} route`);
  }
  const excluded = uiRouteExcludedFiles(input.files);
  if (input.files.length === 0 || excluded.length > 0) {
    return refuse(
      `the PR touches files outside everyday app source and docs, or money, sign-in, security, ringside or offline-data files (${excluded.slice(0, 5).join(', ') || 'no file list'})`
    );
  }
  // ANY edited trusted comment, whatever it looks like now: an edit can turn a
  // review into a comment no header matches, which would silently drop its round.
  // The wrappers never edit.
  const edited = (c: GateComment) => c.updatedAt !== undefined && c.updatedAt !== c.createdAt;
  if (input.comments.filter(commentTrusted).some(edited)) {
    return refuse('a comment by the owner or a collaborator on this PR was edited');
  }
  const chain = roundChain(input.comments);
  const finished = chain.filter(r => r.finished);
  const heads = new Set(finished.map(r => r.head.slice(0, 7)));
  if (heads.size < route.minRounds) {
    return refuse(
      `only ${heads.size} finished Codex/agy round(s) on this PR; the ${route.name} route needs ${route.minRounds}`
    );
  }
  const latest = chain.at(-1)!;
  if (latest.kind !== 'findings' || !latest.finished) {
    return refuse('the latest Codex/agy record is not a finished findings round');
  }
  if (!sameSha(head, latest.head)) {
    return refuse('the latest Codex/agy review is not of this head; review the head first');
  }
  // A review run against a narrow --base never read the earlier commits, so its
  // `Sensitive: none` says nothing about them. Fix-range rounds inherit the start.
  if (!input.coversPr(latest.from!)) {
    return refuse("the latest review's coverage does not reach back to the PR's merge base");
  }
  if (!finished.every(r => attestsNone(r.verdict))) {
    return refuse('not every finished review on this PR says "Sensitive: none"');
  }
  const { lines, json } = (input.findingsOf ?? canonicalFindings)(latest.verdict);
  if (json > 0)
    return refuse(`the latest review lists findings in JSON, which carry no ${route.shape} tag`);
  if (lines.length === 0) return refuse('the latest review lists no open findings to override');
  // Any other line carrying a bare severity tag (`* [P1]`, `1. [P2]`, prose) is a
  // finding in a shape the grammar does not count: refuse rather than drop it.
  // So is a second tag on one line, which the first tag's kind would otherwise cover.
  const tags = (l: string) => l.match(SEVERITY_TAG)?.length ?? 0;
  const tagged = latest.verdict.split('\n').filter(l => tags(l) > 0);
  if ([...lines, ...tagged].some(l => !route.finding.test(l) || tags(l) > 1)) {
    return refuse(
      `the latest review has a finding that is not a P2 or P3 tagged ${route.shape} right after its severity, one per line`
    );
  }
  return { count: lines.length };
}

export type UiOverrideInput = OverrideRouteInput;

/** A refusal message, or undefined when an agent may post the UI-only override. */
export function uiOverrideRefusal(input: UiOverrideInput): string | undefined {
  const open = openFindings(input, {
    name: 'UI-only',
    minRounds: MIN_ROUNDS,
    finding: UI_FINDING,
    shape: '[ui]',
  });
  return 'refusal' in open ? open.refusal : undefined;
}

const ghApi = (args: string[]) =>
  execFileSync(process.env.GH_BIN ?? 'gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

/**
 * Whether a coverage start is at or before the merge base of the PR, asked of
 * GitHub so the caller's `base` argument is never trusted. Throws (fail closed).
 */
export function coverageCheck(pr: string, headSha: string): (from: string) => boolean {
  return from => {
    const base = ghApi([`repos/{owner}/{repo}/pulls/${pr}`, '--jq', '.base.sha']);
    const compare = (a: string, b: string, jq: string) =>
      ghApi([`repos/{owner}/{repo}/compare/${a}...${b}`, '--jq', jq]);
    const mergeBase = compare(base, headSha, '.merge_base_commit.sha');
    if (!/^[0-9a-f]{40}$/.test(mergeBase)) throw new Error('the PR merge base could not be read');
    return ['ahead', 'identical'].includes(compare(from, mergeBase, '.status'));
  };
}

export function fetchComments(pr: string): GateComment[] {
  const out = execFileSync(
    process.env.GH_BIN ?? 'gh',
    ['api', '--paginate', '--slurp', `repos/{owner}/{repo}/issues/${pr}/comments?per_page=100`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  return flattenPages<{
    body: string;
    created_at: string;
    updated_at: string;
    author_association: string;
    user?: { login?: string };
  }>(out).map(c => ({
    body: c.body,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    author: c.user?.login,
    authorAssociation: c.author_association,
  }));
}

// CLI: agent-override-ui.ts <pr> <head-sha> <reason>, PR files on stdin. Exit 1 with a reason when refused.
if (process.argv[1]?.endsWith('agent-override-ui.ts')) {
  const [pr, headSha, reason = ''] = process.argv.slice(2);
  let refusal: string | undefined;
  try {
    if (!pr || !/^\d+$/.test(pr) || !headSha)
      throw new Error('usage: agent-override-ui.ts <pr> <head-sha> <reason>');
    const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
    refusal = uiOverrideRefusal({
      headSha,
      reason,
      files,
      comments: fetchComments(pr),
      coversPr: coverageCheck(pr, headSha),
    });
  } catch (error) {
    refusal = `could not check the UI-only route: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (refusal) {
    console.error(`UI-only route refused: ${refusal}`);
    process.exit(1);
  }
}
