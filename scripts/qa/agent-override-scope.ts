#!/usr/bin/env -S node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON
/**
 * Scope of the owner override an AGENT may post on its own.
 *
 * Richard (2026-12-10) let agent threads post `owner` overrides without typing
 * them, but only for a convergence stop on an everyday PR. Everything else
 * (a "<harness> unavailable" override, or any PR touching money, migrations,
 * security, ringside, or the review tooling itself) still needs his typed words.
 * post-review-gate.sh calls this when it detects an agent caller; the Mac's
 * Claude Code autoMode.allow rule says the same thing in prose.
 */
import { readFileSync } from 'node:fs';

export const CONVERGENCE_REASON = /^convergence stop\s*[-—:]\s*\S/i;

/** Paths an agent may never override on its own. Lower-case match. */
export const SENSITIVE_PATH_PATTERNS: readonly RegExp[] = [
  /^supabase\/migrations\//, // migrations
  /^supabase\/tests\//,
  /stripe|payment|refund|checkout|billing|invoice|payout|ledger|\bfees?\b|promo|discount/, // money
  /rls|\bauth|security|rbac|permission|secret|credential|\.env/, // security
  /ringside|check-?in|scoring/, // show-day ringside
  /^scripts\/qa\//, // review tooling
  /^\.githooks\//,
  /^\.github\//,
  /^\.claude\//,
  /^\.codex\//,
  /^\.agents\//,
  /^(claude|agents)\.md$/,
  /^docs\/agents\//,
];

export function sensitiveFiles(files: readonly string[]): string[] {
  return files.filter((f) => SENSITIVE_PATH_PATTERNS.some((p) => p.test(f.toLowerCase())));
}

/** Returns a refusal message, or undefined when an agent may post this override. */
export function agentOverrideRefusal(reason: string, files: readonly string[]): string | undefined {
  if (!CONVERGENCE_REASON.test(reason)) {
    return `an agent may only post a "convergence stop — ..." override (got "${reason}"); other overrides need the owner's typed words`;
  }
  const hits = sensitiveFiles(files);
  if (hits.length > 0) {
    return `this PR touches money, migration, security, ringside or review-tooling paths (${hits.slice(0, 5).join(', ')}); an agent may not override it`;
  }
  return undefined;
}

if (process.argv[1]?.endsWith('agent-override-scope.ts')) {
  const reason = process.argv[2] ?? '';
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const refusal = agentOverrideRefusal(reason, files);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
}
