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
import { PHONE_WALK_PATHS, walkMatches } from './phone-walk.ts';
import { INDEPENDENT_PATTERNS } from './review-tier.ts';

export const CONVERGENCE_REASON = /^convergence stop\s*[-—:]\s*\S/i;

/**
 * Paths an agent may never override on its own. This sits ON TOP of the review
 * tier's own guardrail list (INDEPENDENT_PATTERNS: workflows, hooks, scripts/qa,
 * edge functions, replication, auth/rbac, stripe/payments) and the ringside
 * phone-walk surfaces, so a path those name can never drift out of this check.
 * The extra patterns below are deliberately broad name matches (lower-cased).
 */
const EXTRA_SENSITIVE_PATTERNS: readonly RegExp[] = [
  /^supabase\//, // migrations, tests, functions, config
  /^packages\//,
  /^package\.json$/, // root qa:* launchers
  /stripe|payment|refund|checkout|billing|invoice|payout|ledger|fee|promo|discount|price|money/,
  /rls|auth|security|rbac|permission|passcode|secret|credential|\.env/,
  /ringside|check-?in|scor|show-?day|at-?show/,
  /delete|remove|admin|desk|entr(y|ies)|user|account|role|withdraw|waitlist|armband|result|dog|person|exhibitor|judge|secretary/, // destructive or show-day data surfaces
];

/**
 * Fail-closed ALLOWLIST (restructured after two review rounds found sensitive
 * paths the keyword list missed): an agent override is only for a PR whose every
 * file sits on a plainly everyday surface. Anything not listed here, or listed
 * but also caught by the sensitive patterns above, needs the owner.
 */
/** Prose docs may name any topic (a judge guide is not a judge feature). */
const DOCS_PATTERN = /^docs\/(?!agents\/)/;

const EVERYDAY_PATTERNS: readonly RegExp[] = [
  /^docs\/(?!agents\/)/,
  /^apps\/[^/]+\/src\/(components|pages|styles|assets)\//,
  /^apps\/[^/]+\/public\//,
];

export function sensitiveFiles(files: readonly string[]): string[] {
  const ringside = new Set(walkMatches(files, PHONE_WALK_PATHS));
  return files.filter(
    f =>
      ringside.has(f) ||
      INDEPENDENT_PATTERNS.some(p => p.test(f)) ||
      (!DOCS_PATTERN.test(f) && EXTRA_SENSITIVE_PATTERNS.some(p => p.test(f.toLowerCase()))) ||
      !EVERYDAY_PATTERNS.some(p => p.test(f))
  );
}

/** Returns a refusal message, or undefined when an agent may post this override. */
export function agentOverrideRefusal(reason: string, files: readonly string[]): string | undefined {
  if (!CONVERGENCE_REASON.test(reason)) {
    return `an agent may only post a "convergence stop — ..." override (got "${reason}"); other overrides need the owner's typed words`;
  }
  const hits = sensitiveFiles(files);
  if (hits.length > 0) {
    return `this PR touches files outside the everyday allowlist (docs, UI components/pages/styles) or on a money, migration, security, ringside or review-tooling path (${hits.slice(0, 5).join(', ')}); an agent may not override it`;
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
