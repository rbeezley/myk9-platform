import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * MYK9-3593: review comments are public, and reviewers link files by the
 * absolute path of the worktree on the reviewing machine. Every path and name
 * here is made up; HOME stands in for the posting machine's account.
 */
const POSTER = resolve(import.meta.dirname, 'post-review-gate.sh');
const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const ELSEWHERE = '/Users/jdoe/My Projects/clone';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fixture(log: string): { gh: string; body: () => string; log: string } {
  const dir = mkdtempSync(join(tmpdir(), 'redact-'));
  dirs.push(dir);
  const gh = join(dir, 'gh');
  const posted = join(dir, 'body.md');
  writeFileSync(gh, `#!/usr/bin/env bash\nprintf '%s' "\${@: -1}" > '${posted}'\n`);
  chmodSync(gh, 0o755);
  const logPath = join(dir, 'review.log');
  writeFileSync(logPath, log);
  return { gh, body: () => readFileSync(posted, 'utf8'), log: logPath };
}

function redact(text: string, home = '/Users/jdoe'): string {
  const f = fixture(text);
  execFileSync(
    'bash',
    [
      '-c',
      '. "$1"; review_post_comment "$2" 1 "$(cat "$3")"',
      'redact',
      resolve(import.meta.dirname, 'review-verdict.sh'),
      f.gh,
      f.log,
    ],
    { cwd: REPO, env: { ...process.env, HOME: home } }
  );
  return f.body();
}

describe('review comments carry no local paths', () => {
  it('posts a gate comment with repo-relative links and the sha256 of the untouched log', () => {
    const log = [
      `No actionable findings. See [gate](file://${REPO}/scripts/qa/post-review-gate.sh#L10),`,
      `[app](file://${ELSEWHERE}/apps/myk9show/src/main.tsx) and`,
      `[tree](file://${REPO}/.claude/worktrees/review-1/scripts/qa/codex-review.sh:12).`,
      'END OF REVIEW',
      '',
    ].join('\n');
    const f = fixture(log);
    execFileSync('bash', [POSTER, '1', 'agy', 'aaaaaaaaa', 'bbbbbbbbb', 'no findings', f.log], {
      cwd: REPO,
      env: { ...process.env, HOME: '/Users/jdoe', GH_BIN: f.gh, PHONE_WALK_BIN: '' },
    });
    const body = f.body();
    expect(body).toContain('[gate](scripts/qa/post-review-gate.sh#L10)');
    expect(body).toContain('[app](<home>/My Projects/clone/apps/myk9show/src/main.tsx)');
    expect(body).toContain('[tree](scripts/qa/codex-review.sh:12)');
    expect(body).not.toMatch(/file:\/\/|\/Users\/|jdoe/);
    expect(body).toContain(`log sha256: ${createHash('sha256').update(log).digest('hex')}`);
  });

  it.each([
    [`${REPO}/.logs/agy.diff`, '.logs/agy.diff'],
    [`file://${ELSEWHERE.replace(' ', '%20')}/docs/a.md`, '<home>/My%20Projects/clone/docs/a.md'],
    ['C:\\Users\\jdoe\\clone\\x.ts', '<home>\\clone\\x.ts'],
    ['c:\\users\\JDoe\\clone', '<home>\\clone'],
    ['C:\\\\Users\\\\jdoe\\\\repo', '<home>\\\\repo'],
    ['/mnt/c/Users/jdoe/apps/a.ts', '<home>/apps/a.ts'],
    ['\\/Users\\/jdoe\\/clone', '<home>\\/clone'],
    [
      `- [P2] /Users/jdoe/a.ts differs from ${REPO}/scripts/qa/a.ts here`,
      '- [P2] <home>/a.ts differs from scripts/qa/a.ts here',
    ],
    ['/private/tmp/c/-Users-jdoe-clone/x', '/private/tmp<home>-clone/x'],
    ['file:///tmp/x.log', '/tmp/x.log'],
    ['https://example.com/home/settings', 'https://example.com/home/settings'],
    ['- `apps/a.ts:3` — [P2] `file://` links', '- `apps/a.ts:3` — [P2] `file://` links'],
  ])('rewrites %s', (input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it.each([
    ['C:\\Users\\jo smith\\notes.txt', '/Users/Jo Smith', '<home>\\notes.txt'],
    ['C:/Users/jo smith/repo', '/Users/Jo Smith', '<home>/repo'],
    ["/Users/O'Neil/repo and more", "/Users/O'Neil", '<home>/repo and more'],
    ['/Users/Jo%20Smith/x', '/Users/Jo Smith', '<home>/x'],
    ['/Users/jo/x and /Users/john/y', '/Users/jo', '<home>/x and /Users/john/y'],
    ['/Users/Jos%C3%A9/x', '/Users/José', '<home>/x'],
    ['/Users/Jo\\ Smith/clone', '/Users/Jo Smith', '<home>/clone'],
    ['file:///Users/O%27Neil/clone', "/Users/O'Neil", '<home>/clone'],
    ["/Users/O'\\''Neil/x", "/Users/O'Neil", '<home>/x'],
    ['/Users/O\\u0027Neil/x', "/Users/O'Neil", '<home>/x'],
    ['/Users/O&#39;Neil/x', "/Users/O'Neil", '<home>/x'],
    ['/Users/%4A%6F+Smith/x', '/Users/Jo Smith', '<home>/x'],
    ['/Users/Jose\u0301/x', '/Users/Jos\u00e9', '<home>/x'],
  ])('rewrites %s for the account %s', (input, home, expected) => {
    expect(redact(input, home)).toBe(expected);
  });

  it('leaves the bare account name alone, so commands and hashes survive', () => {
    const text = 'run pnpm dev:show at 12deb34, says jdoe';
    for (const home of ['/Users/dev', '/Users/deb', '/Users/jdoe'])
      expect(redact(text, home)).toBe(text);
  });

  it('posts nothing when the rewrite cannot run', () => {
    const f = fixture('x');
    expect(() =>
      execFileSync(
        'bash',
        [
          '-c',
          '. "$1"; review_post_comment "$2" 1 "body"',
          'redact',
          resolve(import.meta.dirname, 'review-verdict.sh'),
          f.gh,
        ],
        { env: { ...process.env, REVIEW_NODE_BIN: 'false' }, stdio: 'ignore' }
      )
    ).toThrow();
    expect(() => f.body()).toThrow();
  });

  it('has no review script that comments around the rewrite', () => {
    const direct = readdirSync(import.meta.dirname)
      .filter(n => n.endsWith('.sh') && n !== 'review-verdict.sh')
      .filter(n =>
        /pr comment .*--body/.test(readFileSync(resolve(import.meta.dirname, n), 'utf8'))
      );
    expect(direct).toEqual([]);
  });
});
