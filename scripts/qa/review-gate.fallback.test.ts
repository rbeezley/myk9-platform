import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateReviewGate,
  fallbackDeferralAccepted,
  parseGateComments,
  type GateComment,
} from './review-gate';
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

const EDGE = '.claude/skills/ship-pr/SKILL.md';
const APP_FILE = 'apps/myk9show/src/pages/Foo.tsx';
const PLAYWRIGHT = 'apps/myk9show/playwright.ci.config.ts';

describe('fallbackEligible (MYK9-2922)', () => {
  it('accepts skill and rules docs and Playwright configs only', () => {
    expect(
      fallbackEligible([
        EDGE,
        PLAYWRIGHT,
        '.claude/skills/role-journey/SKILL.md',
        '.claude/skills/screenshot-docs/references/guide-authoring.md',
        'docs/agents/rules-reference.md',
      ])
    ).toBe(true);
  });

  it.each([
    'supabase/functions/validate-passcode/index.ts',
    'supabase/functions/send-results/authz.ts',
    'supabase/functions/send-confirmation-email/auth.ts',
    'supabase/functions/deliver-trial-packet/index.ts',
    'supabase/functions/send-registration-email/index.ts',
    'supabase/functions/admin-delete-user/index.ts',
    'supabase/functions/_shared/http/handler.ts',
    APP_FILE,
    'apps/myk9show/src/components/secretary/VenueLocationCard.tsx',
    'apps/myk9show/src/features/auth/AuthContext.tsx',
    'supabase/functions/calendar-feed/index.ts',
    'supabase/functions/_shared/askq/supportMode.ts',
    'apps/myk9show/playwright.batch3.config.ts',
    'apps/myk9show/src/features/at-show/Foo.tsx',
    'apps/myk9show/src/pages/scoring/Foo.tsx',
    'package.json',
    'supabase/config.toml',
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
    '.claude/skills/supabase/AGENTS.md',
    '.claude/skills/supabase/CLAUDE.md',
    '.claude/skills/supabase/AGENTS.override.md',
    '.codex/skills/ship-pr/scripts/notes.md',
    'supabase/functions/playwright.config.ts',
    'packages/replication/playwright.fake.config.ts',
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
  it('checks the source path of a rename too', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      comments: [comment(fallbackBody())],
      changedFiles: ['.claude/skills/new/SKILL.md'],
      renamedFromFiles: ['scripts/qa/review-gate.ts'],
    });
    expect(result.state).toBe('failure');
  });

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
    expect(result.description).toContain('outside the allowlist');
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

describe('fallback evidence written by the real poster', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const SCRIPT = resolve(import.meta.dirname, 'post-review-gate.sh');
  const good = {
    REVIEW_LENSES: 'correctness\nsecurity',
    FALLBACK_REASON_TEXT: 'Codex unavailable — usage limit; agy unavailable — quota',
    DEFERRED_REVIEW: 'MYK9-2922',
  };

  /** A throwaway repo whose base..head diff touches exactly `files`. */
  function repoWith(
    files: readonly string[],
    rename?: { from: string; to: string }
  ): { cwd: string; base: string; head: string } {
    const cwd = mkdtempSync(join(tmpdir(), 'fallback-repo-'));
    dirs.push(cwd);
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    writeFileSync(join(cwd, 'README'), 'x');
    if (rename) {
      mkdirSync(dirname(join(cwd, rename.from)), { recursive: true });
      writeFileSync(join(cwd, rename.from), 'same content\n'.repeat(20));
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    if (rename) {
      mkdirSync(dirname(join(cwd, rename.to)), { recursive: true });
      git('mv', rename.from, rename.to);
    }
    for (const file of files) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), 'x');
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'head');
    return { cwd, base, head: git('rev-parse', 'HEAD') };
  }

  function post(
    repo: { cwd: string; base: string; head: string },
    reviewer: string,
    verdict: string,
    env: Record<string, string>,
    extraArgs: string[] = []
  ): { code: number; out: string; body: string } {
    const dir = mkdtempSync(join(tmpdir(), 'fallback-gh-'));
    dirs.push(dir);
    const calls = join(dir, 'calls.log');
    const gh = join(dir, 'gh');
    writeFileSync(
      gh,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$@" >> '${calls}'\nprintf -- '---\\n' >> '${calls}'\n`
    );
    chmodSync(gh, 0o755);
    const log = join(dir, 'review.log');
    writeFileSync(
      log,
      extraArgs.includes('--withdraw') ? '- [P1] a.ts:1 broken\n' : 'No actionable defects found.\n'
    );
    const args = [...extraArgs, '1', reviewer, repo.base, repo.head, verdict, log];
    let code = 0;
    let out = '';
    try {
      out = execFileSync('bash', [SCRIPT, ...args], {
        cwd: repo.cwd,
        encoding: 'utf8',
        env: { ...process.env, ...env, GH_BIN: gh },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      code = err.status;
      out = `${err.stdout}${err.stderr}`;
    }
    let body = '';
    try {
      body = readFileSync(calls, 'utf8').split('--body\n')[1]?.split('\n---')[0] ?? '';
    } catch {
      // nothing posted
    }
    return { code, out, body };
  }

  it('posts a body the gate accepts, and the deferral ledger counts it', () => {
    const repo = repoWith(['docs/agents/rules-reference.md', PLAYWRIGHT]);
    const r = post(repo, 'fallback', '2 lenses, all findings addressed', good);
    expect(r.code).toBe(0);
    const gateComment = comment(r.body);
    const result = evaluateReviewGate({
      headSha: repo.head,
      comments: [gateComment],
      changedFiles: ['docs/agents/rules-reference.md', PLAYWRIGHT],
    });
    expect(result.state).toBe('success');
    const evidence = parseGateComments([gateComment])[0]!;
    expect(fallbackDeferralAccepted(evidence)).toBe(true);
  });

  it.each([
    ['a migration', 'supabase/migrations/20261210000000_x.sql'],
    ['a ringside surface', 'apps/myk9show/src/features/at-show/Foo.tsx'],
    ['passcode validation', 'supabase/functions/validate-passcode/index.ts'],
    ['the shared handler', 'supabase/functions/_shared/http/handler.ts'],
  ])('refuses and posts nothing when the diff includes %s', (_name, file) => {
    const repo = repoWith(['docs/agents/rules-reference.md', file]);
    const r = post(repo, 'fallback', '2 lenses, all findings addressed', good);
    expect(r.code).toBe(2);
    if (!file.includes('migrations')) expect(r.out).toContain('does not apply');
    expect(r.body).toBe('');
  });

  it('refuses a move whose source is a protected path', () => {
    const repo = repoWith([], {
      from: 'scripts/qa/guard.ts',
      to: 'docs/agents/rules-reference.md',
    });
    const r = post(repo, 'fallback', '2 lenses, all findings addressed', good);
    expect(r.code).toBe(2);
    expect(r.out).toContain('outside the fallback allowlist');
    expect(r.body).toBe('');
  });

  it('lets a reviewer withdraw fallback evidence with no lenses or reason', () => {
    const repo = repoWith(['docs/agents/rules-reference.md']);
    const r = post(repo, 'fallback', '1 findings, not addressed', {}, ['--withdraw']);
    expect(r.code).toBe(0);
    expect(r.body.split('\n')[0]).toContain('fallback reviewed');
    const result = evaluateReviewGate({
      headSha: repo.head,
      comments: [comment(r.body)],
      changedFiles: ['docs/agents/rules-reference.md'],
    });
    expect(result.state).toBe('failure');
  });
});

describe('fallback failure descriptions fit GitHub’s status limit', () => {
  it('stay within 140 characters for every cause', () => {
    const cases = [
      { body: fallbackBody({ reason: null }), files: [EDGE] },
      { body: fallbackBody({ deferred: null }), files: [EDGE] },
      { body: fallbackBody(), files: [EDGE, APP_FILE] },
    ];
    for (const { body, files } of cases) {
      const result = evaluateReviewGate({
        headSha: HEAD,
        comments: [comment(body)],
        changedFiles: files,
      });
      expect(result.state).toBe('failure');
      expect(result.description.length).toBeLessThanOrEqual(140);
    }
  });
});
