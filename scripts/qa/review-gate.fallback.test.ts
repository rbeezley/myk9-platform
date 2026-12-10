import { describe, expect, it } from 'vitest';
import { evaluateReviewGate, type GateComment } from './review-gate';
import { fallbackEligible, requiredTier } from './review-tier';

// Synthetic SHA and the same fixture shape review-gate.test.ts uses.
const HEAD = 'a'.repeat(40);

function fallbackBody(
  options: { reason?: string | null; deferred?: string | null; lenses?: readonly string[] } = {}
): string {
  const {
    reason = 'Codex unavailable — usage limit; agy unavailable — quota',
    deferred = 'MYK9-2922',
  } = options;
  const lenses = options.lenses ?? ['correctness and data flow', 'security and failure modes'];
  return [
    `Review gate: fallback reviewed abc1234..${HEAD} — ${lenses.length} lenses, all findings addressed`,
    reason === null ? '' : `Fallback reason: ${reason}`,
    deferred === null ? '' : `Deferred re-review: ${deferred}`,
    ...lenses.map(lens => `Adversarial subagent review: ${lens}`),
  ]
    .filter(Boolean)
    .join('\n');
}

function comment(body: string, authorAssociation = 'MEMBER'): GateComment {
  return {
    body,
    createdAt: '2026-12-10T16:00:00Z',
    author: 'rbeezley',
    authorAssociation,
  };
}

const EDGE = 'supabase/functions/_shared/askq/supportMode.ts';
const PLAYWRIGHT = 'apps/myk9show/playwright.ci.config.ts';

describe('fallbackEligible (MYK9-2922)', () => {
  it('accepts edge function, Playwright config and skill or rules docs', () => {
    expect(
      fallbackEligible([
        EDGE,
        PLAYWRIGHT,
        '.claude/skills/ship-pr/SKILL.md',
        'docs/agents/rules-reference.md',
      ])
    ).toBe(true);
  });

  it.each([
    'supabase/functions/stripe-approve-refund/index.ts',
    'supabase/functions/_shared/auth/session.ts',
    'supabase/functions/stripe-webhook/handler.ts',
    'supabase/migrations/20261210000000_x.sql',
    'packages/replication/src/index.ts',
    'scripts/qa/review-gate.ts',
    '.github/workflows/ci.yml',
    '.claude/settings.json',
    '.claude/hooks/guard.sh',
    'CLAUDE.md',
    'apps/myk9show/src/features/payments/Pay.tsx',
    'apps/myk9show/src/services/rbac/roles.ts',
    'supabase/tests/rls_policies.sql',
  ])('keeps %s on Codex', file => {
    expect(fallbackEligible([EDGE, file])).toBe(false);
  });

  it('refuses an empty list', () => {
    expect(fallbackEligible([])).toBe(false);
  });
});

describe('evaluateReviewGate with a fallback review', () => {
  it('passes an everyday independent-floor diff', () => {
    expect(requiredTier([EDGE]).tier).toBe('independent');
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody())],
      changedFiles: [EDGE, PLAYWRIGHT],
    });
    expect(result.state).toBe('success');
  });

  it('refuses a diff that also touches a Codex-only path', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody())],
      changedFiles: [EDGE, 'scripts/qa/review-gate.ts'],
    });
    expect(result.state).toBe('failure');
    expect(result.description).toContain('still needs Codex or agy');
  });

  it('refuses without the reason line naming both reviewers', () => {
    for (const reason of [null, 'Codex unavailable — usage limit', 'agy unavailable — quota']) {
      const result = evaluateReviewGate({
        headSha: HEAD,
        comments: [comment(fallbackBody({ reason }))],
        changedFiles: [EDGE],
      });
      expect(result.state).toBe('failure');
      expect(result.description).toContain('Fallback reason');
    }
  });

  it('refuses without a deferred Codex re-review', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody({ deferred: null }))],
      changedFiles: [EDGE],
    });
    expect(result.state).toBe('failure');
    expect(result.description).toContain('Deferred re-review');
  });

  it('refuses a single lens', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody({ lenses: ['only one'] }))],
      changedFiles: [EDGE],
    });
    expect(result.state).toBe('failure');
  });

  it('never rides on a possibly truncated file list', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody())],
      changedFiles: [EDGE],
      fileListUnusable: true,
    });
    expect(result.state).toBe('failure');
  });

  it('still needs a trusted author', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody(), 'NONE')],
      changedFiles: [EDGE],
    });
    expect(result.state).toBe('failure');
  });
});
