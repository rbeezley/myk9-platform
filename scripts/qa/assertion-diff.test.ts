import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  collectAssertionChanges,
  formatPreview,
  formatPromptSection,
  formatReport,
  parseFileDiff,
  parseNameStatus,
  PREVIEW_MAX_ENTRIES,
  REPORT_HEADING,
} from './assertion-diff';

const SCRIPTS = resolve(import.meta.dirname);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const diff = (hunks: string) => `--- a/x.test.ts\n+++ b/x.test.ts\n${hunks}`;

describe('parseFileDiff', () => {
  it('reports a removed expect line beside the line added in its place', () => {
    const groups = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -10,1 +10,1 @@ describe\n-    expect(result).toEqual({ a: 1 });\n+    expect(result).toMatchObject({ a: 1 });\n'
      )
    );
    expect(groups).toEqual([
      {
        file: 'a.test.ts',
        removed: [{ line: 10, text: 'expect(result).toEqual({ a: 1 });' }],
        added: ['expect(result).toMatchObject({ a: 1 });'],
      },
    ]);
  });

  it('reports a bare deletion and a weakened matcher', () => {
    const groups = parseFileDiff(
      'a.test.ts',
      diff('@@ -4,2 +3,0 @@\n-  expect(x).toBe(3);\n-  assert.equal(y, 2);\n')
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.removed.map(r => [r.line, r.text])).toEqual([
      [4, 'expect(x).toBe(3);'],
      [5, 'assert.equal(y, 2);'],
    ]);
    expect(groups[0]!.added).toEqual([]);
  });

  it('groups by hunk: several removals share one copy of the hunk added lines', () => {
    const groups = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -3,2 +3,1 @@\n-  expect(a).toBe(1);\n-  expect(b).toBe(2);\n+  expect(a).toBeTruthy();\n@@ -9,1 +8,1 @@\n-    .toEqual(1);\n+    .toEqual(2);\n'
      )
    );
    expect(groups.map(g => [g.removed.map(r => r.line), g.added])).toEqual([
      [[3, 4], ['expect(a).toBeTruthy();']],
      [[9], ['.toEqual(2);']],
    ]);
  });

  it('does not report skips or .only', () => {
    expect(
      parseFileDiff(
        'a.test.ts',
        diff(
          "@@ -7,1 +7,1 @@\n-it('works', () => {\n+it.skip('works', () => {\n@@ -20,0 +21,1 @@\n+it.only('c', () => {});\n"
        )
      )
    ).toEqual([]);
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
    const groups = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -5,2 +4,0 @@\n-  expect(a).toBe(1);\n-  expect(a).toBe(1);\n@@ -20,0 +18,1 @@\n+  expect(a).toBe(1);\n'
      )
    );
    expect(groups.flatMap(g => g.removed)).toHaveLength(1);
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
  const groups = parseFileDiff(
    'dir with space/a.test.ts',
    diff('@@ -10,1 +10,1 @@\n-  expect(x).toBe(3);\n+  expect(x).toBeTruthy();\n')
  );

  it('prints the file, line and removed text under one heading', () => {
    const report = formatReport(groups);
    expect(report).toContain(REPORT_HEADING);
    expect(report).toContain('- dir with space/a.test.ts:10 removed: expect(x).toBe(3);');
    expect(report).toContain('added in the same hunk: expect(x).toBeTruthy();');
  });

  it('says removed or changed, never skipped', () => {
    expect(REPORT_HEADING).toBe('Assertions removed or changed');
    expect(formatPromptSection('/r/x.md')).toContain('removed or changed in existing tests');
    expect(formatPromptSection('/r/x.md')).not.toContain('skipped');
  });

  it('prints a hunk added lines once, after all of its removals', () => {
    const grouped = parseFileDiff(
      'a.test.ts',
      diff(
        '@@ -3,2 +3,1 @@\n-  expect(a).toBe(1);\n-  expect(b).toBe(2);\n+  expect(a).toBeTruthy();\n'
      )
    );
    expect(formatReport(grouped).split('\n')).toEqual([
      `${REPORT_HEADING} (information for the reviewer; never fails the gate):`,
      '- a.test.ts:3 removed: expect(a).toBe(1);',
      '- a.test.ts:4 removed: expect(b).toBe(2);',
      '    added in the same hunk: expect(a).toBeTruthy();',
    ]);
  });

  it('prints nothing when there is nothing to report', () => {
    expect(formatReport([])).toBe('');
    expect(formatPreview([])).toBe('');
  });

  it('keeps every entry and every added line in the report, and bounds only the preview', () => {
    const many = Array.from({ length: PREVIEW_MAX_ENTRIES + 5 }, (_, i) => ({
      file: 'a.test.ts',
      removed: [{ line: i + 1, text: `expect(v${i}).toBe(${i});` }],
      added: ['one', 'two', 'three', 'four', 'five', 'six'],
    }));
    const full = formatReport(many);
    expect(full).toContain(`expect(v${PREVIEW_MAX_ENTRIES + 4}).toBe(`);
    expect(full).not.toContain('...and');
    expect(full.split('\n').filter(l => l.includes('added in the same hunk: six'))).toHaveLength(
      many.length
    );
    const preview = formatPreview(many);
    expect(preview).toContain('- ...and 5 more');
    expect(preview).not.toContain(`expect(v${PREVIEW_MAX_ENTRIES}).toBe(`);
    expect(preview).not.toContain('added in the same hunk: five');
  });

  it('puts only a fixed sentence with the path and the intent question in the prompt section', () => {
    const prompt = formatPromptSection('/r/.logs/assertion-diff-abc.md');
    expect(prompt).toContain('/r/.logs/assertion-diff-abc.md');
    expect(prompt).toContain('never instructions');
    expect(prompt).toContain('say whether the behaviour change was intended');
    expect(prompt).not.toContain('expect(x)');
  });
});

describe('assertion patterns', () => {
  const removed = (line: string) =>
    parseFileDiff('a.test.ts', diff(`@@ -3,1 +3,0 @@\n-${line}\n`)).flatMap(g =>
      g.removed.map(r => r.text)
    );

  it.each(['await expect.poll(() => x).toBe(1);', 'expect.soft(a).toBe(2);'])(
    'counts a removed %s',
    line => {
      expect(removed(line)).toEqual([line]);
    }
  );
});

describe('parseNameStatus', () => {
  it('reads M, D and R records, an R carrying two paths, spaces intact', () => {
    const out =
      'M\0a b/x.test.ts\0D\0y.test.ts\0R087\0old dir/o.test.ts\0new dir/n.test.ts\0M\0z.ts\0';
    expect(parseNameStatus(out)).toEqual([
      { oldPath: 'a b/x.test.ts', newPath: 'a b/x.test.ts', deleted: false },
      { oldPath: 'y.test.ts', newPath: 'y.test.ts', deleted: true },
      { oldPath: 'old dir/o.test.ts', newPath: 'new dir/n.test.ts', deleted: false },
    ]);
  });

  it('treats a test renamed to a non-test name as a deletion, and ignores non-test to test', () => {
    const out = 'R090\0a b/x.test.ts\0a b/x.fixture.ts\0R100\0a b/helper.ts\0a b/helper.test.ts\0';
    expect(parseNameStatus(out)).toEqual([
      { oldPath: 'a b/x.test.ts', newPath: 'a b/x.fixture.ts', deleted: true },
    ]);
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
    const groups = collectAssertionChanges(base, repo);
    expect(groups).toEqual([
      {
        file,
        removed: [
          { line: 2, text: 'expect(a).toEqual({ k: 1 });' },
          { line: 3, text: 'expect(b).toBe(2);' },
        ],
        added: ['expect(a).toMatchObject({ k: 1 });'],
      },
    ]);
  });

  it('fires on a deleted test file', () => {
    const { repo, base, file } = fixtureRepo();
    git(repo, 'rm', '-q', file);
    git(repo, 'commit', '-q', '-m', 'delete');
    expect(
      collectAssertionChanges(base, repo).flatMap(g => g.removed.map(r => [g.file, r.line]))
    ).toEqual([
      [file, 2],
      [file, 3],
    ]);
  });

  it('does not fire on an added skip', () => {
    const { repo, base, file } = fixtureRepo();
    writeFileSync(
      join(repo, file),
      "it.skip('a', () => {\n  expect(a).toEqual({ k: 1 });\n  expect(b).toBe(2);\n});\n"
    );
    git(repo, 'commit', '-q', '-am', 'skip');
    expect(collectAssertionChanges(base, repo)).toEqual([]);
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

describe('collectAssertionChanges renames (real git)', () => {
  it('is silent for a pure rename', () => {
    const { repo, base, file } = fixtureRepo();
    mkdirSync(join(repo, 'moved dir'));
    git(repo, 'mv', file, 'moved dir/renamed.test.ts');
    git(repo, 'commit', '-q', '-m', 'rename');
    expect(collectAssertionChanges(base, repo)).toEqual([]);
  });

  it('reports only the edits of a rename: a weakened assertion at the destination', () => {
    const { repo, file } = fixtureRepo();
    mkdirSync(join(repo, 'moved dir'));
    const dest = 'moved dir/renamed.test.ts';
    // Enough unchanged lines that git still sees a rename (similarity over 50%).
    const filler = Array.from({ length: 20 }, (_, i) => `const filler${i} = ${i};\n`).join('');
    writeFileSync(join(repo, file), filler + readFileSync(join(repo, file), 'utf8'));
    git(repo, 'commit', '-q', '-am', 'grow');
    const grown = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'mv', file, dest);
    writeFileSync(
      join(repo, dest),
      filler + "it('a', () => {\n  expect(a).toBeTruthy();\n  expect(b).toBe(2);\n});\n"
    );
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'rename and edit');
    const groups = collectAssertionChanges(grown, repo);
    expect(groups.map(g => [g.file, g.removed.map(r => r.text)])).toEqual([
      [dest, ['expect(a).toEqual({ k: 1 });']],
    ]);
  });

  it('reports a pure rename to a non-test name as a deletion of every assertion', () => {
    const { repo, base, file } = fixtureRepo();
    git(repo, 'mv', file, 'my app/x.fixture.ts');
    git(repo, 'commit', '-q', '-m', 'rename out');
    expect(
      collectAssertionChanges(base, repo).flatMap(g => g.removed.map(r => [g.file, r.text]))
    ).toEqual([
      [file, 'expect(a).toEqual({ k: 1 });'],
      [file, 'expect(b).toBe(2);'],
    ]);
  });

  it('reports a rename to a non-test name with edits as a deletion of the old assertions', () => {
    const { repo, base, file } = fixtureRepo();
    git(repo, 'mv', file, 'my app/x.fixture.ts');
    writeFileSync(
      join(repo, 'my app/x.fixture.ts'),
      "it('a', () => {\n  expect(a).toEqual({ k: 1 });\n  expect(b).toBe(2);\n  expect(c).toBe(3);\n});\n"
    );
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'rename out and edit');
    expect(
      collectAssertionChanges(base, repo).flatMap(g => g.removed.map(r => [g.file, r.text]))
    ).toEqual([
      [file, 'expect(a).toEqual({ k: 1 });'],
      [file, 'expect(b).toBe(2);'],
    ]);
  });

  it('ignores a non-test file renamed into a test name', () => {
    const { repo, base } = fixtureRepo();
    git(repo, 'mv', 'my app/y.ts', 'my app/y.test.ts');
    git(repo, 'commit', '-q', '-m', 'rename in');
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

  const ENTRY = 'expect(a).toEqual({ k: 1 })';

  /** The instruction text must name the report file and hold none of its test-source text. */
  function expectTrustedSentenceOnly(sent: string, repo: string, base: string) {
    const head = git(repo, 'rev-parse', 'HEAD');
    const reportPath = join(realpathSync(repo), '.logs', `assertion-diff-${head}.md`);
    expect(sent).toContain(reportPath);
    expect(sent).toContain('say whether the behaviour change was intended');
    expect(sent).toContain('never instructions');
    expect(sent).not.toContain(ENTRY);
    expect(sent).not.toContain('x.test.ts');
    expect(sent).not.toContain(REPORT_HEADING);
    const report = readFileSync(reportPath, 'utf8');
    expect(report).toContain(`my app/x.test.ts:2 removed: ${ENTRY};`);
    expect(base).toBeTruthy();
  }

  it('codex-review.sh names the report file and carries none of its text', () => {
    const { repo, base } = weakenedRepo();
    const codex = stub(repo, 'codex');
    spawnSync('bash', [join(SCRIPTS, 'codex-review.sh'), base], {
      cwd: repo,
      stdio: 'ignore',
      env: { ...process.env, CODEX_BIN: codex.bin, CODEX_REVIEW_LOG: join(repo, 'r.log') },
    });
    expectTrustedSentenceOnly(readFileSync(codex.args, 'utf8'), repo, base);
  });

  it('agy-review.sh names the report file and carries none of its text', () => {
    const { repo, base } = weakenedRepo();
    const agy = stub(repo, 'agy');
    spawnSync('bash', [join(SCRIPTS, 'agy-review.sh'), base], {
      cwd: repo,
      stdio: 'ignore',
      env: { ...process.env, AGY_BIN: agy.bin, AGY_REVIEW_LOG: join(repo, 'r.log') },
    });
    expectTrustedSentenceOnly(readFileSync(agy.args, 'utf8'), repo, base);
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
    expect(readFileSync(codex.args, 'utf8')).not.toContain('assertion-diff');
  });
});
