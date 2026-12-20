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
 * The reviewer decides what is UI, never the agent: the tags are read from the
 * reviewer's own evidence comment, which post-review-gate.sh posted from the
 * hashed log. Any doubt refuses (fail closed): an untagged or `[code]` finding,
 * a P0 or P1, a clean or missing latest review, fewer than three rounds, or an
 * unreadable comment list.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CONVERGENCE_REASON } from './agent-override-scope.ts';
import { PHONE_WALK_PATHS, walkMatches } from './phone-walk.ts';
import { INDEPENDENT_PATTERNS } from './review-tier.ts';
import {
  commentTrusted,
  flattenPages,
  parseGateComments,
  type GateComment,
} from './review-gate.ts';

/** Where every file of a UI-route PR must sit: app source, app public assets, or docs. */
const UI_ROUTE_FILES = /^apps\/[^/]+\/(src|public)\/|^docs\/(?!agents\/)/;
/**
 * Never on the UI route, on top of the review tier's guardrail list
 * (INDEPENDENT_PATTERNS: workflows, scripts/qa, edge functions, packages/replication,
 * rls/grants, auth/rbac/roles/permissions, stripe/payout/refund/checkout/payments)
 * and the ringside and check-in desk surfaces (phone-walk.ts).
 */
const UI_ROUTE_EXCLUDED: readonly RegExp[] = [
  /(^|\/)replication\//i, // offline show-day data
  /fee|billing|invoice|ledger|money|price|pricing|promo|discount|subscription/i,
  /^apps\/[^/]+\/src\/test\/(ci|security|rbac|database|architecture)\//, // guard tests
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
const ROUND_REVIEWERS: ReadonlySet<string> = new Set(['codex', 'agy']);

/** A finding bullet as the review contract writes it: `- [P2] ...` or `- [P2][ui] ...`. */
const FINDING = /^\s*[-*]\s+(?:\*\*)?\[P([0-9])\](?:\*\*)?(.*)$/;
/** A P0 or P1 the reviewer parked is still a finding for every consumer (review-verdict.sh). */
const PARKED_SEVERE = /^\s*[-*]\s+(?:\*\*)?\[(?:unlikely|earlier-round) P[01]\]/i;
/** The kind tag must come right after the severity. */
const UI_TAG = /^\s*\[ui\]/i;

/** Open findings in a verdict block, as `{ severity, ui }`; parked or pre-existing bullets are not open. */
export function openFindings(body: string): { severity: number; ui: boolean }[] {
  const seen = new Set<string>();
  const out: { severity: number; ui: boolean }[] = [];
  for (const line of body.split('\n')) {
    if (PARKED_SEVERE.test(line)) {
      out.push({ severity: 1, ui: false });
      continue;
    }
    const m = FINDING.exec(line);
    if (!m) continue;
    // post-review-gate.sh sometimes carries the verdict twice; count each finding once.
    const key = line.trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ severity: Number(m[1]), ui: UI_TAG.test(m[2] ?? '') });
  }
  return out;
}

export interface UiOverrideInput {
  /** 7-40 hex: the head the override is for. */
  headSha: string;
  reason: string;
  files: readonly string[];
  comments: readonly GateComment[];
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
    return `the PR touches files outside everyday app source and docs, or money, security, ringside or offline-data files (${excluded.slice(0, 5).join(', ') || 'no file list'})`;
  }
  const rounds = parseGateComments(input.comments.filter(commentTrusted))
    .filter(e => ROUND_REVIEWERS.has(e.reviewer))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const reviewedHeads = new Set(rounds.map(e => e.head.toLowerCase()));
  if (reviewedHeads.size < MIN_ROUNDS) {
    return `only ${reviewedHeads.size} Codex/agy round(s) on this PR; the UI-only route needs ${MIN_ROUNDS}`;
  }
  const latest = rounds.at(-1);
  const latestHead = latest?.head.toLowerCase() ?? '';
  if (!latest || !(head.startsWith(latestHead) || latestHead.startsWith(head))) {
    return 'the latest Codex/agy review is not of this head; review the head first';
  }
  const findings = openFindings(latest.body);
  if (findings.length === 0) return 'the latest review lists no open findings to override';
  if (findings.some(f => f.severity <= 1)) return 'the latest review has a P0 or P1 finding';
  if (findings.some(f => !f.ui)) {
    return 'the latest review has a finding the reviewer did not tag [ui]';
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
