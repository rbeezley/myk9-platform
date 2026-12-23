import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Shell-level check of the MYK9-3347 follow-up route: an agent's convergence-stop
 * override on app source is posted only when the latest Codex/agy round, after
 * two or more rounds, tagged every open finding [ui], [test] or [edge] and the reason names the filed follow-ups. The rules themselves are
 * unit-tested in agent-override-followup.test.ts; this proves post-review-gate.sh
 * actually consults them.
 */
const SCRIPT = resolve(import.meta.dirname, 'post-review-gate.sh');
const HEAD = '5af9af158';
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A finished round as codex-review.sh posts it: the findings comment, then its withdrawal. */
const review = (head: string, finding: string, at: string) => {
  const meta = { author_association: 'OWNER', user: { login: 'rbeezley' } };
  const later = at.replace(':00Z', ':05Z');
  return [
    {
      ...meta,
      body: `Codex findings for ${head} (not gate evidence):\nCoverage: complete from 0a2020c7a\n\n${finding}\nSensitive: none\n`,
      created_at: at,
      updated_at: at,
    },
    {
      ...meta,
      body: `Review gate: codex reviewed 0a2020c7a..${head} — 1 findings, not addressed\nlog sha256: 00\n`,
      created_at: later,
      updated_at: later,
    },
  ];
};

function stub(latestFinding: string): { bin: string; calls: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'gh-ui-stub-'));
  dirs.push(dir);
  const calls = join(dir, 'calls.log');
  const comments = join(dir, 'comments.json');
  writeFileSync(
    comments,
    JSON.stringify([
      [
        ...review('111111111', '- [P2][code] **Old** — x', '2026-12-20T01:00:00Z'),
        ...review(HEAD, latestFinding, '2026-12-20T03:00:00Z'),
      ],
    ])
  );
  const bin = join(dir, 'gh');
  writeFileSync(
    bin,
    [
      '#!/usr/bin/env bash',
      `printf '%s\\n' "$@" >> '${calls}'`,
      `printf -- '---\\n' >> '${calls}'`,
      'case "$*" in',
      '  *"/files?"*) printf "apps/myk9show/src/pages/secretary/EntryFormsTab.tsx\\t\\n" ;;',
      '  *"--jq .changed_files"*) echo 1 ;;',
      `  *"--jq .base.sha"*) echo ${'b'.repeat(40)} ;;`,
      `  *"--jq .merge_base_commit.sha"*) echo ${'c'.repeat(40)} ;;`,
      `  *"compare/0a2020c7a...${'c'.repeat(40)}"*) echo "$COMPARE_STATUS" ;;`,
      `  *"issues/42/comments"*) cat '${comments}' ;;`,
      'esac',
      '',
    ].join('\n')
  );
  chmodSync(bin, 0o755);
  return { bin, calls, dir };
}

function run(
  gh: { bin: string; dir: string },
  compareStatus = 'ahead'
): { code: number; out: string } {
  try {
    return {
      code: 0,
      out: execFileSync(
        'bash',
        [SCRIPT, '42', 'owner', '0a2020c7a', HEAD, 'override, floor was independent', '/dev/null'],
        {
          encoding: 'utf8',
          // Outside any repository, so the fixture SHAs never resolve against this checkout.
          cwd: gh.dir,
          env: {
            ...process.env,
            CLAUDECODE: '1',
            CLAUDE_CODE_ENTRYPOINT: '',
            CODEX_SANDBOX: '',
            CODEX_CI: '',
            MYK9_OWNER_OVERRIDE_UNSCOPED: '',
            OVERRIDE_REASON: 'convergence stop — follow-ups: MYK9-523',
            DEFERRED_REVIEW: 'MYK9-523',
            GH_BIN: gh.bin,
            COMPARE_STATUS: compareStatus,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      ),
    };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

describe('post-review-gate.sh follow-up agent override (MYK9-3347)', () => {
  it('posts an agent override when round 2 found only a filed [test] finding', () => {
    const gh = stub('- [P2][test] **Weak assertion** — x');
    const r = run(gh);
    expect(r.out).toContain('follow-up route');
    expect(r.code).toBe(0);
    expect(readFileSync(gh.calls, 'utf8')).toContain('Review gate: owner');
  });

  it('refuses a [code] finding, and posts nothing', () => {
    const gh = stub('- [P2][code] **Saves twice** — x');
    const r = run(gh);
    expect(r.code).toBe(2);
    expect(r.out).toContain('agent override refused');
    expect(readFileSync(gh.calls, 'utf8')).not.toContain('Review gate: owner');
  });
});
