import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  collectAssertionChanges,
  formatPromptSection,
  formatReport,
  parseFileDiff,
  REPORT_HEADING,
  tomlEscape,
} from './assertion-diff';

const SCRIPTS = resolve(import.meta.dirname);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const diff = (hunks: string) => `--- a/x.test.ts\n+++ b/x.test.ts\n${hunks}`;

describe('parseFileDiff', () => {
  it('reports a removed expect line beside the line added in its place', () => {
    const changes = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -10,1 +10,1 @@ describe\n-    expect(result).toEqual({ a: 1 });\n+    expect(result).toMatchObject({ a: 1 });\n'
      )
    );
    expect(changes).toEqual([
      {
        file: 'a.test.ts',
        line: 10,
        kind: 'removed',
        text: 'expect(result).toEqual({ a: 1 });',
        added: ['expect(result).toMatchObject({ a: 1 });'],
      },
    ]);
  });

  it('reports a bare deletion and a weakened matcher', () => {
    const changes = parseFileDiff(
      'a.test.ts',
      diff('@@ -4,2 +3,0 @@\n-  expect(x).toBe(3);\n-  assert.equal(y, 2);\n')
    );
    expect(changes.map(c => [c.line, c.text])).toEqual([
      [4, 'expect(x).toBe(3);'],
      [5, 'assert.equal(y, 2);'],
    ]);
  });

  it('reports a matcher changed on a continuation line, and an added .only', () => {
    const changes = parseFileDiff(
      'a.test.ts',
      diff(
        "@@ -9,1 +9,1 @@\n-    .toEqual(1);\n+    .toEqual(2);\n@@ -20,0 +21,1 @@\n+it.only('c', () => {});\n"
      )
    );
    expect(changes.map(c => [c.kind, c.line, c.text])).toEqual([
      ['removed', 9, '.toEqual(1);'],
      ['skip', 21, "it.only('c', () => {});"],
    ]);
  });

  it('reports added skips', () => {
    const changes = parseFileDiff(
      'a.test.ts',
      diff(
        "@@ -7,1 +7,1 @@\n-it('works', () => {\n+it.skip('works', () => {\n@@ -20,0 +21,2 @@\n+xit('a', () => {});\n+describe.todo('b');\n"
      )
    );
    expect(changes.map(c => [c.kind, c.line, c.text])).toEqual([
      ['skip', 7, "it.skip('works', () => {"],
      ['skip', 21, "xit('a', () => {});"],
      ['skip', 22, "describe.todo('b');"],
    ]);
  });

  it('is silent when the diff only adds tests', () => {
    expect(
      parseFileDiff(
        'a.test.ts',
        diff("@@ -30,0 +31,3 @@\n+it('new', () => {\n+  expect(1).toBe(1);\n+});\n")
      )
    ).toEqual([]);
  });

  it('is silent for an assertion moved unchanged, or only re-indented', () => {
    expect(
      parseFileDiff(
        'a.test.ts',
        diff(
          '@@ -5,1 +4,0 @@\n-  expect(a).toBe(1);\n@@ -20,0 +20,1 @@\n+      expect(a).toBe(1);\n'
        )
      )
    ).toEqual([]);
  });

  it('matches moves one for one: two removals need two identical adds', () => {
    const changes = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -5,2 +4,0 @@\n-  expect(a).toBe(1);\n-  expect(a).toBe(1);\n@@ -20,0 +18,1 @@\n+  expect(a).toBe(1);\n'
      )
    );
    expect(changes).toHaveLength(1);
  });

  it('ignores removed non-assertion lines and does not read file headers as lines', () => {
    expect(
      parseFileDiff(
        'a.test.ts',
        '--- a/x.test.ts\n+++ b/x.test.ts\n@@ -1,1 +1,1 @@\n-const a = 1;\n+const a = 2;\n'
      )
    ).toEqual([]);
  });
});

describe('formatReport / formatPromptSection', () => {
  const changes = parseFileDiff(
    'dir with space/a.test.ts',
    diff('@@ -10,1 +10,1 @@\n-  expect(x).toBe(3);\n+  expect(x).toBeTruthy();\n')
  );

  it('prints the file, line and removed text under one heading', () => {
    const report = formatReport(changes);
    expect(report).toContain(REPORT_HEADING);
    expect(report).toContain('- dir with space/a.test.ts:10 removed: expect(x).toBe(3);');
    expect(report).toContain('added in the same hunk: expect(x).toBeTruthy();');
  });

  it('prints nothing when there is nothing to report', () => {
    expect(formatReport([])).toBe('');
    expect(formatPromptSection([])).toBe('');
  });

  it('asks the reviewer whether each behaviour change was intended', () => {
    const prompt = formatPromptSection(changes);
    expect(prompt).toContain('say whether the behaviour change it implies was intended');
    expect(prompt).toContain('expect(x).toBe(3);');
  });

  it('escapes a TOML basic string onto one line', () => {
    expect(tomlEscape('a "q" \\ b\nc\td\u0001')).toBe('a \\"q\\" \\\\ b\\nc\\td');
  });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' }
  ).trim();
}

/** A repo whose base commit holds a test file inside a directory with a space in its name. */
function fixtureRepo(): { repo: string; base: string; file: string } {
  const repo = mkdtempSync(join(tmpdir(), 'assertion-diff-'));
  dirs.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  mkdirSync(join(repo, 'my app'));
  const file = 'my app/x.test.ts';
  writeFileSync(
    join(repo, file),
    "it('a', () => {\n  expect(a).toEqual({ k: 1 });\n  expect(b).toBe(2);\n});\n"
  );
  writeFileSync(join(repo, 'my app/y.ts'), 'export const y = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  return { repo, base: git(repo, 'rev-parse', 'HEAD'), file };
}

describe('collectAssertionChanges (real git, path with a space)', () => {
  it('fires on a weakened and a removed assertion', () => {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(join(repo, file), "it('a', () => {\n  expect(a).toMatchObject({ k: 1 });\n});\n");
    git(repo, 'commit', '-q', '-am', 'weaken');
    const changes = collectAssertionChanges(base, repo);
    expect(changes.map(c => [c.file, c.line, c.text])).toEqual([
      [file, 2, 'expect(a).toEqual({ k: 1 });'],
      [file, 3, 'expect(b).toBe(2);'],
    ]);
    expect(changes[0]!.added).toEqual(['expect(a).toMatchObject({ k: 1 });']);
  });

  it('fires on a deleted test file', () => {
    const { repo, base, file } = fixtureRepo();
    git(repo, 'rm', '-q', file);
    git(repo, 'commit', '-q', '-m', 'delete');
    expect(collectAssertionChanges(base, repo).map(c => [c.file, c.line])).toEqual([
      [file, 2],
      [file, 3],
    ]);
  });

  it('fires on an added skip', () => {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(
      join(repo, file),
      "it.skip('a', () => {\n  expect(a).toEqual({ k: 1 });\n  expect(b).toBe(2);\n});\n"
    );
    git(repo, 'commit', '-q', '-am', 'skip');
    expect(collectAssertionChanges(base, repo).map(c => [c.kind, c.line])).toEqual([['skip', 1]]);
  });

  it('is silent for added tests, a new test file, a moved assertion and non-test edits', () => {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(
      join(repo, file),
      "it('a', () => {\n  expect(b).toBe(2);\n  expect(a).toEqual({ k: 1 });\n});\nit('more', () => {\n  expect(c).toBe(3);\n});\n"
    );
    writeFileSync(join(repo, 'my app/new one.test.ts'), "it('n', () => { expect(1).toBe(1); });\n");
    writeFileSync(join(repo, 'my app/y.ts'), 'export const y = 2;\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'add');
    expect(collectAssertionChanges(base, repo)).toEqual([]);
  });
});

describe('wrappers carry the list into the review prompt', () => {
  function weakenedRepo() {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(join(repo, file), "it('a', () => {\n  expect(a).toBeTruthy();\n});\n");
    git(repo, 'commit', '-q', '-am', 'weaken');
    return { repo, base, file };
  }

  function stub(dir: string, name: string): { bin: string; args: string } {
    const bin = join(dir, name);
    const args = join(dir, `${name}.args`);
    writeFileSync(
      bin,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > '${args}'\n${name === 'codex' ? "printf 'codex\\nNo actionable defects found.\\n'" : "printf 'No findings\\nEND OF REVIEW\\n'"}\n`
    );
    chmodSync(bin, 0o755);
    return { bin, args };
  }

  it('codex-review.sh puts the entry and the intent question in developer_instructions', () => {
    const { repo, base } = weakenedRepo();
    const codex = stub(repo, 'codex');
    spawnSync('bash', [join(SCRIPTS, 'codex-review.sh'), base], {
      cwd: repo,
      stdio: 'ignore',
      env: { ...process.env, CODEX_BIN: codex.bin, CODEX_REVIEW_LOG: join(repo, 'r.log') },
    });
    const sent = readFileSync(codex.args, 'utf8');
    expect(sent).toContain('my app/x.test.ts:2 removed: expect(a).toEqual({ k: 1 });');
    expect(sent).toContain('say whether the behaviour change it implies was intended');
  });

  it('agy-review.sh puts the same list in the prompt', () => {
    const { repo, base } = weakenedRepo();
    const agy = stub(repo, 'agy');
    spawnSync('bash', [join(SCRIPTS, 'agy-review.sh'), base], {
      cwd: repo,
      stdio: 'ignore',
      env: { ...process.env, AGY_BIN: agy.bin, AGY_REVIEW_LOG: join(repo, 'r.log') },
    });
    const sent = readFileSync(agy.args, 'utf8');
    expect(sent).toContain('my app/x.test.ts:2 removed: expect(a).toEqual({ k: 1 });');
    expect(sent).toContain('say whether the behaviour change it implies was intended');
  });

  it('adds nothing for a branch that only adds tests', () => {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(
      join(repo, file),
      "it('a', () => {\n  expect(a).toEqual({ k: 1 });\n  expect(b).toBe(2);\n});\nit('b', () => {});\n"
    );
    git(repo, 'commit', '-q', '-am', 'add');
    const codex = stub(repo, 'codex');
    spawnSync('bash', [join(SCRIPTS, 'codex-review.sh'), base], {
      cwd: repo,
      stdio: 'ignore',
      env: { ...process.env, CODEX_BIN: codex.bin, CODEX_REVIEW_LOG: join(repo, 'r.log') },
    });
    expect(readFileSync(codex.args, 'utf8')).not.toContain('Assertion changes');
  });
});
