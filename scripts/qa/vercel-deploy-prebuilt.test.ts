import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * MYK9-2605: the deploy step hung and died with "fetch failed" on 8 of 11 runs.
 * These known-answer tests run the real script against a stub `pnpm` whose
 * behavior per call comes from the test (exit code, stdout, stderr).
 */
const SCRIPT = resolve(import.meta.dirname, 'vercel-deploy-prebuilt.sh');
const TOKEN = 'tok_secret_value_123';
const URL_OK = 'https://myk9-platform-abc123.vercel.app';
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

interface Attempt {
  exit: number;
  stdout?: string;
  stderr?: string;
}

function run(attempts: Attempt[]): {
  status: number | null;
  stdout: string;
  stderr: string;
  output: string;
  calls: string[];
} {
  const dir = mkdtempSync(join(tmpdir(), 'vercel-deploy-'));
  dirs.push(dir);
  const bin = join(dir, 'bin');
  const temp = join(dir, 'runner-temp');
  for (const d of [bin, temp]) mkdirSync(d);
  // Attempt N reads N.exit / N.out / N.err; the stub counts its own calls.
  attempts.forEach((a, i) => {
    writeFileSync(join(dir, `${i + 1}.exit`), String(a.exit));
    writeFileSync(join(dir, `${i + 1}.out`), a.stdout ?? '');
    writeFileSync(join(dir, `${i + 1}.err`), a.stderr ?? '');
  });
  writeFileSync(join(dir, 'count'), '0');
  writeFileSync(join(dir, 'calls.txt'), '');
  writeFileSync(
    join(bin, 'pnpm'),
    [
      '#!/usr/bin/env bash',
      `d="${dir}"`,
      'n=$(( $(cat "$d/count") + 1 ))',
      'echo "$n" >"$d/count"',
      'echo "$*" >>"$d/calls.txt"',
      '[ -f "$d/$n.exit" ] || { echo "unexpected call $n" >&2; exit 99; }',
      'cat "$d/$n.err" >&2',
      'printf "%s" "$(cat "$d/$n.out")"',
      'exit "$(cat "$d/$n.exit")"',
      '',
    ].join('\n')
  );
  chmodSync(join(bin, 'pnpm'), 0o755);
  const out = join(dir, 'github-output');
  writeFileSync(out, '');
  const r = spawnSync('bash', ['-e', SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: process.env.HOME,
      GITHUB_OUTPUT: out,
      RUNNER_TEMP: temp,
      VERCEL_CLI: 'vercel@59',
      VERCEL_TOKEN: TOKEN,
      VERCEL_DEPLOY_RETRY_WAIT_SECONDS: '0',
    },
  });
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    output: readFileSync(out, 'utf8'),
    calls: readFileSync(join(dir, 'calls.txt'), 'utf8').trim().split('\n').filter(Boolean),
  };
}

const DEBUG_1 = 'DEBUG request POST /v13/deployments\nError: fetch failed\ncause: UND_ERR_SOCKET';

describe('vercel-deploy-prebuilt.sh', { timeout: 30_000 }, () => {
  it('deploys on the first attempt: url output, Deployed line, no debug log, one call', () => {
    const r = run([{ exit: 0, stdout: `${URL_OK}\n`, stderr: 'DEBUG noisy success log' }]);
    expect(r.status).toBe(0);
    expect(r.output).toBe(`url=${URL_OK}\n`);
    expect(r.stdout).toContain(`Deployed: ${URL_OK}`);
    expect(r.stdout).not.toContain('DEBUG');
    expect(r.stderr).not.toContain('DEBUG');
    expect(r.calls).toHaveLength(1);
  });

  it('passes the deploy flags including --debug, and never prints the token', () => {
    const r = run([{ exit: 0, stdout: URL_OK }]);
    expect(r.calls[0]).toBe(
      `dlx vercel@59 deploy --prebuilt --prod --yes --debug --token=${TOKEN}`
    );
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it('retries once after a failed first attempt, shows its debug tail, and uses the second URL', () => {
    const r = run([
      { exit: 1, stderr: DEBUG_1 },
      { exit: 0, stdout: URL_OK },
    ]);
    expect(r.status).toBe(0);
    expect(r.calls).toHaveLength(2);
    expect(r.stdout).toContain('vercel deploy attempt 1 failed (exit status 1)');
    expect(r.stdout).toContain('Error: fetch failed');
    expect(r.stdout).toContain('cause: UND_ERR_SOCKET');
    expect(r.stdout).toContain('retrying once');
    expect(r.output).toBe(`url=${URL_OK}\n`);
    expect(r.stdout).toContain(`Deployed: ${URL_OK}`);
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it('prints only the last 200 lines of a long debug log', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `debug line ${i + 1}`).join('\n');
    const r = run([
      { exit: 1, stderr: lines },
      { exit: 0, stdout: URL_OK },
    ]);
    expect(r.stdout).toContain('debug line 300');
    expect(r.stdout).toContain('debug line 101');
    expect(r.stdout).not.toContain('debug line 100\n');
  });

  it('fails the step after two failed attempts, writes no output, names both attempts', () => {
    const r = run([
      { exit: 1, stderr: DEBUG_1 },
      { exit: 2, stderr: 'second attempt debug' },
    ]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(2);
    expect(r.output).toBe('');
    expect(r.stdout).toContain('attempt 1 failed (exit status 1)');
    expect(r.stdout).toContain('attempt 2 failed (exit status 2)');
    expect(r.stdout).toContain('second attempt debug');
    expect(r.stderr).toContain('Both vercel deploy attempts failed');
    expect(r.stderr).toContain('state of production is not known');
    expect(r.stderr).toContain('https://myk9show.com/build-sha.txt');
    expect(r.stderr).toContain('without rebuild_live');
    expect(r.stderr).toContain('repeats its inputs');
    expect(r.stderr).not.toContain('is safe');
    expect(r.stderr).not.toContain('was not updated');
    expect(r.stdout).not.toContain('Deployed:');
  });

  it('does not retry an exit 0 with no URL: a deployment may exist', () => {
    const r = run([
      { exit: 0, stdout: 'stdout line one\nstdout line two', stderr: 'quiet' },
      { exit: 0, stdout: URL_OK },
    ]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(1);
    expect(r.output).toBe('');
    expect(r.stdout).toContain('stdout line one');
    expect(r.stderr).toContain('did not finish with exactly one deployment URL');
    expect(r.stderr).toContain('a deployment may exist');
    expect(r.stderr).toContain('did not retry');
    expect(r.stderr).toContain('https://myk9show.com/build-sha.txt');
    expect(r.stderr).toContain('without rebuild_live');
    expect(r.stderr).not.toContain('is safe');
  });

  it('does not retry an exit 0 with no URL on the second attempt either', () => {
    const r = run([
      { exit: 1, stderr: DEBUG_1 },
      { exit: 0, stdout: '' },
    ]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(2);
    expect(r.output).toBe('');
    expect(r.stderr).toContain('did not retry');
  });

  it('prints only the first 20 lines of stdout for an unusable exit 0', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `out line ${i + 1}`).join('\n');
    const r = run([{ exit: 0, stdout: lines }]);
    expect(r.stdout).toContain('out line 20');
    expect(r.stdout).not.toContain('out line 21');
  });

  it('tolerates a noise line next to exactly one URL and outputs only the URL', () => {
    const r = run([{ exit: 0, stdout: `pnpm notice something\r\n\r\n${URL_OK}\r\n` }]);
    expect(r.status).toBe(0);
    expect(r.calls).toHaveLength(1);
    expect(r.output).toBe(`url=${URL_OK}\n`);
  });

  it('counts the same URL printed twice as one', () => {
    const r = run([{ exit: 0, stdout: `${URL_OK}\n${URL_OK}\n` }]);
    expect(r.status).toBe(0);
    expect(r.output).toBe(`url=${URL_OK}\n`);
  });

  it('refuses two different URL lines and writes nothing', () => {
    const r = run([{ exit: 0, stdout: `${URL_OK}\nhttps://other-xyz.vercel.app\n` }]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(1);
    expect(r.output).toBe('');
  });

  it('cuts each printed CLI line to 500 characters and keeps normal lines whole', () => {
    const r = run([
      { exit: 1, stderr: `short line\n${'x'.repeat(5000)}` },
      { exit: 0, stdout: URL_OK },
    ]);
    expect(r.stdout).toContain('short line\n');
    expect(r.stdout).toContain('x'.repeat(500));
    expect(r.stdout).not.toContain('x'.repeat(501));
    const lines = r.stdout.split('\n');
    const token = lines.find(l => l.startsWith('::stop-commands::'))!.slice(17);
    expect(lines).toContain(`::${token}::`);
  });

  it('brackets CLI output with stop-commands so an injected :: line is inert', () => {
    const r = run([
      { exit: 1, stderr: 'before\n::error::injected\nafter' },
      { exit: 0, stdout: URL_OK },
    ]);
    const lines = r.stdout.split('\n');
    const open = lines.findIndex(l => l.startsWith('::stop-commands::'));
    const token = lines[open]!.slice('::stop-commands::'.length);
    expect(token).toMatch(/^[0-9a-f]{16,}$/);
    const close = lines.indexOf(`::${token}::`);
    const injected = lines.indexOf('::error::injected');
    expect(open).toBeGreaterThanOrEqual(0);
    expect(injected).toBeGreaterThan(open);
    expect(close).toBeGreaterThan(injected);
  });

  it('does not retry a non-zero exit that printed a deployment URL: it exists', () => {
    const r = run([
      { exit: 1, stdout: `${URL_OK}\n`, stderr: DEBUG_1 },
      { exit: 0, stdout: URL_OK },
    ]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(1);
    expect(r.output).toBe('');
    expect(r.stdout).toContain(URL_OK);
    expect(r.stdout).toContain('Error: fetch failed');
    expect(r.stderr).toContain('a deployment may exist');
    expect(r.stderr).toContain('did not retry');
    expect(r.stderr).not.toContain('Both vercel deploy attempts failed');
  });

  it('does not publish again when attempt 2 fails after printing a URL', () => {
    const r = run([
      { exit: 1, stderr: DEBUG_1 },
      { exit: 1, stdout: URL_OK },
    ]);
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(2);
    expect(r.output).toBe('');
    expect(r.stderr).toContain('did not retry');
    expect(r.stderr).not.toContain('Both vercel deploy attempts failed');
  });
});
