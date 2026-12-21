#!/usr/bin/env -S node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON
/**
 * The third route for an AGENT's convergence-stop override (MYK9-3347).
 *
 * Richard (2026-12-21): on an everyday app PR, an agent may override a convergence
 * stop when the latest finished Codex/agy round found only test or edge-case issues
 * and each one is filed as a Linear follow-up. Same shape as agent-override-ui.ts,
 * which it reuses (round chain, Sensitive attestation, canonical finding grammar):
 *
 * - the reviewer, never the agent, tags each finding `[ui]`, `[test]` or `[edge]`
 *   right after a P2/P3 severity (the contract in codex-review.sh defines the tags);
 * - EVERY finished round says `Sensitive: none`;
 * - at least MIN_ROUNDS finished rounds on distinct heads, the latest of this head;
 * - files are everyday app source, public assets or docs, outside the hard
 *   guardrails (money, migrations, security, ringside, offline data, review tooling);
 * - the reason names the filed follow-ups (`follow-ups: MYK9-1, MYK9-2`), at least
 *   one distinct issue per finding, and DEFERRED_REVIEW is one of them, so the
 *   weekly reconciliation (deferred-reviews.ts) proves at least one resolves.
 *
 * File names are NOT matched (lesson of PR 5107 and MYK9-3309). Any doubt refuses.
 */
import { readFileSync } from 'node:fs';
import {
  MIN_ROUNDS as UI_MIN_ROUNDS,
  attestsNone,
  canonicalFindings,
  fetchComments,
  roundChain,
  sameSha,
  uiRouteExcludedFiles,
} from './agent-override-ui.ts';
import { CONVERGENCE_REASON } from './agent-override-scope.ts';
import type { GateComment } from './review-gate.ts';

/** Finished reviewer rounds before an agent may override on this route. */
export const MIN_ROUNDS = Math.min(2, UI_MIN_ROUNDS);

/** The only finding shape: tag-first P2 or P3, then [ui], [test] or [edge]. */
const FOLLOWUP_FINDING = /^\s*([-*]\s*)*- (\*\*)?\[P[23]\](\*\*)?\[(ui|test|edge)\]/;
const SEVERITY_TAG = /\[P[0-9]\]/;
const ISSUE_ID = /\b[A-Z][A-Z0-9]*-\d+\b/g;
const FOLLOWUPS_CLAUSE = /follow-ups?:\s*((?:[A-Z][A-Z0-9]*-\d+(?:\s*,\s*)?)+)/;

export interface FollowupOverrideInput {
  headSha: string;
  reason: string;
  deferredReview: string;
  files: readonly string[];
  comments: readonly GateComment[];
  findingsOf?: (body: string) => { lines: string[]; json: number };
}

/** A refusal message, or undefined when an agent may post the follow-up override. */
export function followupOverrideRefusal(input: FollowupOverrideInput): string | undefined {
  const head = input.headSha.toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(head)) return 'the head is not a commit SHA';
  if (!CONVERGENCE_REASON.test(input.reason)) {
    return 'only a "convergence stop — ..." override can take the follow-up route';
  }
  const excluded = uiRouteExcludedFiles(input.files);
  if (input.files.length === 0 || excluded.length > 0) {
    return `the PR touches files outside everyday app source and docs, or money, sign-in, security, ringside or offline-data files (${excluded.slice(0, 5).join(', ') || 'no file list'})`;
  }
  const chain = roundChain(input.comments);
  const finished = chain.filter(r => r.finished);
  const heads = new Set(finished.map(r => r.head.slice(0, 7)));
  if (heads.size < MIN_ROUNDS) {
    return `only ${heads.size} finished Codex/agy round(s) on this PR; the follow-up route needs ${MIN_ROUNDS}`;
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
  if (json > 0) return 'the latest review lists findings in JSON, which carry no kind tag';
  if (lines.length === 0) return 'the latest review lists no open findings to override';
  const tagged = latest.verdict.split('\n').filter(l => SEVERITY_TAG.test(l));
  if ([...lines, ...tagged].some(l => !FOLLOWUP_FINDING.test(l))) {
    return 'the latest review has a finding that is not a P2 or P3 tagged [ui], [test] or [edge] right after its severity';
  }
  const clause = FOLLOWUPS_CLAUSE.exec(input.reason)?.[1] ?? '';
  const filed = new Set(clause.match(ISSUE_ID) ?? []);
  if (filed.size < lines.length) {
    return `the reason must say "follow-ups: <ISSUE-ID>, ..." naming at least ${lines.length} distinct filed issue(s), one per open finding (found ${filed.size})`;
  }
  if (!filed.has(input.deferredReview.trim())) {
    return 'DEFERRED_REVIEW must be one of the follow-up issues named in the reason';
  }
  return undefined;
}

// CLI: agent-override-followup.ts <pr> <head-sha> <reason> <deferred-review>, PR files on stdin.
if (process.argv[1]?.endsWith('agent-override-followup.ts')) {
  const [pr, headSha, reason = '', deferredReview = ''] = process.argv.slice(2);
  let refusal: string | undefined;
  try {
    if (!pr || !/^\d+$/.test(pr) || !headSha)
      throw new Error(
        'usage: agent-override-followup.ts <pr> <head-sha> <reason> <deferred-review>'
      );
    const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
    refusal = followupOverrideRefusal({
      headSha,
      reason,
      deferredReview,
      files,
      comments: fetchComments(pr),
    });
  } catch (error) {
    refusal = `could not check the follow-up route: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (refusal) {
    console.error(`Follow-up route refused: ${refusal}`);
    process.exit(1);
  }
}
