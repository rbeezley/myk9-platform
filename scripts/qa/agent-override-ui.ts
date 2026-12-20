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
 * missing latest round, fewer than three finished rounds, or an unreadable
 * comment list.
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
 * Never on the UI route, on top of the review tier's guardrail list
 * (INDEPENDENT_PATTERNS: workflows, scripts/qa, edge functions, packages/replication,
 * rls/grants, auth/rbac/roles/permissions directories, stripe/payout/refund/checkout/payments)
 * and the ringside and check-in desk surfaces (phone-walk.ts). Matched on the whole
 * path, so a file NAME such as SmartSignInPage.tsx or useRefundEntryForms.ts counts.
 * This list is the second limit, not the first: the reviewer's own `Sensitive:`
 * line (see SENSITIVE_NONE) decides first, so a name this list misses still needs
 * the reviewer to have said the diff touches none of these areas.
 */
const UI_ROUTE_EXCLUDED: readonly RegExp[] = [
  /(^|\/)replication\//i, // offline show-day data
  /fee|billing|invoice|ledger|money|price|pricing|promo|discount|subscription|refund|payment|payout|stripe|checkout|charge|receipt|order/i,
  /sign-?in|sign-?up|log-?in|log-?out|auth|session|password|passkey|token|oauth|otp|role|permission|rbac|access|impersonat|invite/i,
  /ringside|scor(e|ing)|judge|steward|check-?in|armband|result|placement|qualif|offline|sync|outbox|mutation/i,
  /^apps\/[^/]+\/src\/test\//, // tests, including the guard suites
  /(^|\/)(lib|services|api|db|database|supabase|store|stores)\//i, // data and server access layers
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
  withdrawal: boolean;
  /** The reviewer's verdict text (for a gate line, its <details> block). */
  verdict: string;
}

const FINDINGS_HEAD = /^(Codex|Agy) findings for ([0-9a-f]{7,40}) \(not gate evidence\):$/;
const GATE_HEAD = /^Review gate: (codex|agy) reviewed [0-9a-f]{7,40}\.\.([0-9a-f]{7,40}) — (.*)$/;
const COVERAGE = /^Coverage: complete from [0-9a-f]{7,40}$/;
const WITHDRAWAL = /^\d+ findings?, not addressed$/;
const DETAILS_VERDICT = /```text\n([\s\S]*?)\n```/;

function roundRecord(body: string): RoundRecord | undefined {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const finished = COVERAGE.test(lines[1] ?? '');
  const f = FINDINGS_HEAD.exec(lines[0] ?? '');
  if (f) {
    const verdict = lines.slice(2).join('\n');
    return {
      kind: 'findings',
      reviewer: f[1]!.toLowerCase(),
      head: f[2]!,
      finished,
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
      withdrawal: WITHDRAWAL.test(g[3]!.trim()),
      verdict,
    };
  }
  return undefined;
}

const sameSha = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/**
 * The PR's Codex/agy records, oldest first, from trusted comments only, with each
 * wrapper's paired withdrawal (same reviewer and head, right after its findings
 * comment) folded into that findings comment.
 */
export function roundChain(comments: readonly GateComment[]): RoundRecord[] {
  const records = comments
    .filter(commentTrusted)
    .slice()
    .sort((x, y) => (x.updatedAt ?? x.createdAt).localeCompare(y.updatedAt ?? y.createdAt))
    .map(c => roundRecord(c.body))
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
const SENSITIVE_LINE = /^\s*(?:\*\*)?Sensitive:/i;
const SENSITIVE_NONE = /^\s*(?:\*\*)?Sensitive:(?:\*\*)?\s*none\.?\s*$/i;
function attestsNone(verdict: string): boolean {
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
const SEVERITY_TAG = /\[P[0-9]\]/;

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

export interface UiOverrideInput {
  /** 7-40 hex: the head the override is for. */
  headSha: string;
  reason: string;
  files: readonly string[];
  comments: readonly GateComment[];
  /** Injectable for tests; defaults to running review-verdict.sh. */
  findingsOf?: (body: string) => { lines: string[]; json: number };
}

/** A refusal message, or undefined when an agent may post the UI-only override. */
export function uiOverrideRefusal(input: UiOverrideInput): string | undefined {
  const head = input.headSha.toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(head)) return 'the head is not a commit SHA';
  if (!CONVERGENCE_REASON.test(input.reason)) {
    return 'only a "convergence stop — ..." override can take the UI-only route';
  }
  const excluded = uiRouteExcludedFiles(input.files);
  if (input.files.length === 0 || excluded.length > 0) {
    return `the PR touches files outside everyday app source and docs, or money, sign-in, security, ringside or offline-data files (${excluded.slice(0, 5).join(', ') || 'no file list'})`;
  }
  const chain = roundChain(input.comments);
  const finished = chain.filter(r => r.finished);
  const heads = new Set(finished.map(r => r.head.slice(0, 7)));
  if (heads.size < MIN_ROUNDS) {
    return `only ${heads.size} finished Codex/agy round(s) on this PR; the UI-only route needs ${MIN_ROUNDS}`;
  }
  const latest = chain.at(-1)!;
  if (latest.kind !== 'findings' || !latest.finished) {
    return 'the latest Codex/agy record is not a finished findings round';
  }
  if (!sameSha(head, latest.head)) {
    return 'the latest Codex/agy review is not of this head; review the head first';
  }
  if (!finished.every(r => attestsNone(r.verdict))) {
    return 'not every finished review on this PR says "Sensitive: none"';
  }
  const { lines, json } = (input.findingsOf ?? canonicalFindings)(latest.verdict);
  if (json > 0) return 'the latest review lists findings in JSON, which carry no [ui] tag';
  if (lines.length === 0) return 'the latest review lists no open findings to override';
  // Any other line carrying a bare severity tag (`* [P1]`, `1. [P2]`, prose) is a
  // finding in a shape the grammar does not count: refuse rather than drop it.
  const tagged = latest.verdict.split('\n').filter(l => SEVERITY_TAG.test(l));
  if ([...lines, ...tagged].some(l => !UI_FINDING.test(l))) {
    return 'the latest review has a finding that is not a P2 or P3 tagged [ui] right after its severity';
  }
  return undefined;
}

function fetchComments(pr: string): GateComment[] {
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
    refusal = uiOverrideRefusal({ headSha, reason, files, comments: fetchComments(pr) });
  } catch (error) {
    refusal = `could not check the UI-only route: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (refusal) {
    console.error(`UI-only route refused: ${refusal}`);
    process.exit(1);
  }
}
