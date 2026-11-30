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

interface StubCall {
  exit: number;
  stdout?: string;
  stderr?: string;
}

function run(plan: StubCall[]): {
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
  // Call N reads N.exit / N.out / N.err; the stub counts its own calls.
  plan.forEach((a, i) => {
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

const DEBUG = 'DEBUG request POST /v13/deployments\nError: fetch failed\ncause: UND_ERR_SOCKET';
const NO_URL_LINE = 'vercel deploy exited 0 but printed no single deployment URL.';

/** The failing-run facts every failure shares: one call, nothing written for later steps. */
function expectFailed(r: ReturnType<typeof run>): void {
  expect(r.status).toBe(1);
  expect(r.calls).toHaveLength(1);
  expect(r.output).toBe('');
  expect(r.stdout).not.toContain('Deployed:');
  expect(r.stdout + r.stderr).not.toMatch(/retry|safe|rebuild_live/i);
  expect(r.stdout + r.stderr).not.toContain(TOKEN);
}

describe('vercel-deploy-prebuilt.sh', { timeout: 30_000 }, () => {
  it('deploys: url output, Deployed line, no debug text, one call', () => {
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

  it('tolerates a noise line next to exactly one URL and outputs only the URL', () => {
    const r = run([{ exit: 0, stdout: `pnpm notice something\r\n\r\n${URL_OK}\r\n` }]);
    expect(r.status).toBe(0);
    expect(r.output).toBe(`url=${URL_OK}\n`);
  });

  it('counts the same URL printed twice as one', () => {
    const r = run([{ exit: 0, stdout: `${URL_OK}\n${URL_OK}\n` }]);
    expect(r.status).toBe(0);
    expect(r.output).toBe(`url=${URL_OK}\n`);
  });

  it('fails on two different URL lines and writes nothing', () => {
    const r = run([{ exit: 0, stdout: `${URL_OK}\nhttps://other-xyz.vercel.app\n` }]);
    expectFailed(r);
    expect(r.stderr.trim()).toBe(NO_URL_LINE);
  });

  it('fails on a non-zero exit: status line, debug tail, one call, nothing written', () => {
    const r = run([{ exit: 7, stderr: DEBUG }]);
    expectFailed(r);
    expect(r.stderr.trim()).toBe('vercel deploy failed with exit status 7.');
    expect(r.stdout).toContain('Error: fetch failed');
    expect(r.stdout).toContain('cause: UND_ERR_SOCKET');
    expect(r.stdout).toContain('exit status 7');
    expect(r.stdout).toContain('(no stdout)');
  });

  it('fails on a non-zero exit that printed a URL and shows it in the stdout block', () => {
    const r = run([{ exit: 1, stdout: `${URL_OK}\n`, stderr: DEBUG }]);
    expectFailed(r);
    expect(r.stderr.trim()).toBe('vercel deploy failed with exit status 1.');
    expect(r.stdout).toContain(URL_OK);
    expect(r.stdout).not.toContain('(no stdout)');
  });

  it('fails on exit 0 with empty stdout', () => {
    const r = run([{ exit: 0, stdout: '', stderr: 'quiet debug' }]);
    expectFailed(r);
    expect(r.stderr.trim()).toBe(NO_URL_LINE);
    expect(r.stdout).toContain('quiet debug');
  });

  it('prints only the last 200 lines of the debug log', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `debug line ${i + 1}`).join('\n');
    const r = run([{ exit: 1, stderr: lines }]);
    expect(r.stdout).toContain('debug line 300');
    expect(r.stdout).toContain('debug line 101');
    expect(r.stdout).not.toContain('debug line 100\n');
  });

  it('prints only the first 20 lines of stdout', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `out line ${i + 1}`).join('\n');
    const r = run([{ exit: 0, stdout: lines }]);
    expect(r.stdout).toContain('out line 20');
    expect(r.stdout).not.toContain('out line 21');
  });

  it('cuts each printed CLI line to 500 characters and keeps normal lines whole', () => {
    const r = run([{ exit: 1, stderr: `short line\n${'x'.repeat(5000)}` }]);
    expect(r.stdout).toContain('short line\n');
    expect(r.stdout).toContain('x'.repeat(500));
    expect(r.stdout).not.toContain('x'.repeat(501));
    const lines = r.stdout.split('\n');
    const token = lines.find(l => l.startsWith('::stop-commands::'))!.slice(17);
    expect(lines).toContain(`::${token}::`);
  });

  it('brackets CLI output with stop-commands so an injected :: line is inert', () => {
    const r = run([{ exit: 1, stderr: 'before\n::error::injected\nafter' }]);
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
});
