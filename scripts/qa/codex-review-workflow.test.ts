import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3041 guardrails for .github/workflows/codex-review.yml. The workflow runs
 * a secret on `pull_request_target`, so the properties that keep PR code away
 * from that secret are pinned here instead of living only in a comment.
 */
const source = readFileSync(resolve(process.cwd(), '.github/workflows/codex-review.yml'), 'utf8');
interface Step {
  name: string;
  text: string;
  uses?: string;
  timeout?: number;
}
/** The workflow has no YAML parser dependency here: steps are the `      - name:` blocks. */
const stepsText = source.slice(source.indexOf('\n    steps:\n'));
const steps: Step[] = stepsText
  .split(/\n      - (?=name: )/)
  .slice(1)
  .map(text => ({
    text,
    name: /^name: (.+)$/m.exec(text)?.[1] ?? '',
    uses: /^\s+uses: (\S+)/m.exec(text)?.[1],
    timeout: Number(/timeout-minutes: (\d+)/.exec(text)?.[1] ?? 0),
  }));
const header = source.slice(0, source.indexOf('\n    steps:\n'));
const jobTimeout = Number(/^    timeout-minutes: (\d+)/m.exec(header)?.[1] ?? 0);

describe('codex-review workflow guardrails', () => {
  it('triggers only on pull_request_target labeled', () => {
    expect(source).toMatch(/^on:\n  pull_request_target:\n    types: \[labeled\]\n\npermissions:/m);
    expect(source).not.toMatch(
      /^\s+(pull_request|push|workflow_dispatch|issue_comment|schedule):/m
    );
  });
  it('runs only for the codex-review label, same-repo, non-draft PRs', () => {
    expect(header).toContain("github.event.label.name == 'codex-review'");
    expect(header).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(header).toContain('github.event.pull_request.draft == false');
  });
  it('checks out the base branch for scripts and the PR head only into pr/', () => {
    const checkouts = steps.filter(s => s.uses?.startsWith('actions/checkout'));
    expect(checkouts).toHaveLength(2);
    const [base, pr] = checkouts;
    expect(base?.text).toContain('path: base');
    expect(base?.text).not.toContain('ref:');
    expect(pr?.text).toContain('path: pr');
    expect(pr?.text).toContain('ref: ${{ github.event.pull_request.head.sha }}');
    expect(pr?.text).toContain('persist-credentials: false');
  });
  it('never runs a script, install or build from the pr/ checkout', () => {
    for (const step of steps) {
      expect(step.text, step.name).not.toMatch(
        /(^|[\s"'=])(\.\/)?pr\/(scripts|node_modules|\.github)/m
      );
      expect(step.text, step.name).not.toMatch(/\bnpx\b|\bnpm\b|\bpnpm (?!add -g @openai\/codex@)/);
      expect(step.text, step.name).not.toMatch(/\bsource\s+pr\//);
    }
    // The only `cd pr` is the review step, which then runs the BASE copy of the script.
    const cds = steps.filter(s => /^\s+cd pr$/m.test(s.text));
    expect(cds.map(s => s.name)).toEqual(['Review the PR head with Codex and post the evidence']);
    expect(cds[0]?.text).toContain('bash "$GITHUB_WORKSPACE/base/scripts/qa/codex-review.sh"');
  });
  it('gives the Codex login secret only to the configure step', () => {
    const holders = steps.filter(s => s.text.includes('${{ secrets.')).map(s => s.name);
    expect(holders).toEqual(['Configure Codex (read-only, no project docs, stripped env)']);
    expect(source.match(/\$\{\{\s*secrets\./g)?.length).toBe(1);
    expect(source).toContain('secrets.CODEX_AUTH_JSON');
  });
  it('masks every credential value and binds the artifact to the posted comment id', () => {
    expect(source).toContain('::add-mask::$value');
    expect(source).toContain('issuecomment-');
    expect(source).toContain('"$comment_id"');
  });
  it('runs Codex read-only, without approvals or project docs, with a stripped env', () => {
    expect(source).toContain('sandbox_mode = "read-only"');
    expect(source).toContain('approval_policy = "never"');
    expect(source).toContain('project_doc_max_bytes = 0');
    expect(source).toContain('inherit = "core"');
  });
  it('gives every step a time limit, and the job a larger backstop', () => {
    expect(steps.length).toBeGreaterThan(8);
    for (const step of steps) expect(step.timeout, step.name).toBeGreaterThan(0);
    const sum = steps.reduce((total, step) => total + (step.timeout ?? 0), 0);
    expect(jobTimeout).toBeGreaterThanOrEqual(sum);
  });
  it('pins third-party action major versions and the Codex CLI version', () => {
    for (const step of steps.filter(s => s.uses)) expect(step.uses).toMatch(/@v\d+$/);
    expect(source).toMatch(/pnpm add -g @openai\/codex@\d+\.\d+\.\d+/);
  });
  it('grants no more than the gate and the poster need', () => {
    const block = /^permissions:\n((?:  .+\n)+)/m.exec(source)?.[1] ?? '';
    expect(
      block
        .trim()
        .split('\n')
        .map(l => l.trim())
    ).toEqual([
      'contents: read',
      'pull-requests: write',
      'issues: write',
      'statuses: write',
      'actions: read',
      'checks: read',
    ]);
  });
  it('uploads the artifact with the name the gate verifies and re-runs the base gate script', () => {
    expect(source).toContain('base/scripts/qa/workflow-evidence.ts');
    expect(source).toContain('base/scripts/qa/review-gate.ts');
  });
});

describe('ci-gh-shim.sh', () => {
  const shim = resolve(process.cwd(), 'scripts/qa/ci-gh-shim.sh');
  function run(args: string[], env: Record<string, string>): { code: number; calls: string } {
    const dir = mkdtempSync(join(tmpdir(), 'shim-'));
    const calls = join(dir, 'calls');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" >> '${calls}'\n`);
    chmodSync(join(dir, 'gh'), 0o755);
    try {
      execFileSync('bash', [shim, ...args], {
        env: { PATH: `${dir}:${process.env.PATH}`, REVIEW_PR_NUMBER: '7', ...env },
        stdio: 'pipe',
      });
      return { code: 0, calls: readFileSync(calls, 'utf8') };
    } catch (e) {
      let text = '';
      try {
        text = readFileSync(calls, 'utf8');
      } catch {
        // nothing was called
      }
      return { code: (e as { status: number }).status, calls: text };
    }
  }
  it('refuses a comment that contains either credential', () => {
    for (const env of [
      { OPENAI_API_KEY: 'sk-secret-123456' },
      { GH_TOKEN: 'ghs_secret_123456' },
    ] as Record<string, string>[]) {
      const secret = Object.values(env)[0] ?? '';
      const r = run(['pr', 'comment', '7', '--body', `oops ${secret} oops`], env);
      expect(r.code).toBe(97);
      expect(r.calls).toBe('');
    }
  });
  it('refuses a comment containing a value from the secrets file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shim-secrets-'));
    writeFileSync(join(dir, 's.txt'), 'refresh-token-value-abcdef\n');
    const r = run(['pr', 'comment', '7', '--body', 'x refresh-token-value-abcdef y'], {
      CI_SHIM_SECRETS_FILE: join(dir, 's.txt'),
    });
    expect(r.code).toBe(97);
  });
  it('records the URL gh prints for a posted comment', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shim-urls-'));
    const out = join(dir, 'urls.txt');
    const dirBin = mkdtempSync(join(tmpdir(), 'shim-gh-'));
    writeFileSync(
      join(dirBin, 'gh'),
      "#!/usr/bin/env bash\necho 'https://github.com/o/r/pull/7#issuecomment-123'\n"
    );
    chmodSync(join(dirBin, 'gh'), 0o755);
    execFileSync('bash', [shim, 'pr', 'comment', '7', '--body', 'fine'], {
      env: { PATH: `${dirBin}:${process.env.PATH}`, REVIEW_COMMENT_URLS_FILE: out },
      stdio: 'pipe',
    });
    expect(readFileSync(out, 'utf8')).toBe('https://github.com/o/r/pull/7#issuecomment-123\n');
  });
  it('passes an ordinary comment through and adds the PR number to a bare pr view', () => {
    expect(
      run(['pr', 'comment', '7', '--body', 'fine'], { GH_TOKEN: 'ghs_secret_123456' }).code
    ).toBe(0);
    const view = run(['pr', 'view', '--json', 'number'], {});
    expect(view.calls.split('\n').slice(0, 3)).toEqual(['pr', 'view', '7']);
  });
});
