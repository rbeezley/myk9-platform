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
  coverageCheck,
  fetchComments,
  openFindings,
  type OverrideRouteInput,
} from './agent-override-ui.ts';

/** Finished reviewer rounds before an agent may override on this route. */
export const MIN_ROUNDS = Math.min(2, UI_MIN_ROUNDS);

/** The only finding shape: tag-first P2 or P3, then [ui], [test] or [edge]. */
const FOLLOWUP_FINDING = /^\s*([-*]\s*)*- (\*\*)?\[P[23]\](\*\*)?\[(ui|test|edge)\]/;
const ISSUE_ID = /\b[A-Z][A-Z0-9]*-\d+\b/g;
const FOLLOWUPS_CLAUSE = /follow-ups?:\s*((?:[A-Z][A-Z0-9]*-\d+(?:\s*,\s*)?)+)/;

export interface FollowupOverrideInput extends OverrideRouteInput {
  deferredReview: string;
}

/** A refusal message, or undefined when an agent may post the follow-up override. */
export function followupOverrideRefusal(input: FollowupOverrideInput): string | undefined {
  const open = openFindings(input, {
    name: 'follow-up',
    minRounds: MIN_ROUNDS,
    finding: FOLLOWUP_FINDING,
    shape: '[ui], [test] or [edge]',
  });
  if ('refusal' in open) return open.refusal;
  const clause = FOLLOWUPS_CLAUSE.exec(input.reason)?.[1] ?? '';
  const filed = new Set(clause.match(ISSUE_ID) ?? []);
  if (filed.size < open.count) {
    return `the reason must say "follow-ups: <ISSUE-ID>, ..." naming at least ${open.count} distinct filed issue(s), one per open finding (found ${filed.size})`;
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
      coversPr: coverageCheck(pr, headSha),
    });
  } catch (error) {
    refusal = `could not check the follow-up route: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (refusal) {
    console.error(`Follow-up route refused: ${refusal}`);
    process.exit(1);
  }
}
