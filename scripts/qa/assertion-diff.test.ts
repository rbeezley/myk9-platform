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
    expect(formatPreview([])).toBe('');
  });

  it('keeps every entry and every added line in the report, and bounds only the preview', () => {
    const many = Array.from({ length: PREVIEW_MAX_ENTRIES + 5 }, (_, i) => ({
      file: 'a.test.ts',
      line: i + 1,
      kind: 'removed' as const,
      text: `expect(v${i}).toBe(${i});`,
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

describe('assertion and skip patterns', () => {
  const removed = (line: string) =>
    parseFileDiff('a.test.ts', diff(`@@ -3,1 +3,0 @@\n-${line}\n`)).map(c => c.text);
  const added = (line: string) =>
    parseFileDiff('a.test.ts', diff(`@@ -3,0 +3,1 @@\n+${line}\n`)).map(c => [c.kind, c.text]);

  it.each(['await expect.poll(() => x).toBe(1);', 'expect.soft(a).toBe(2);'])(
    'counts a removed %s',
    line => {
      expect(removed(line)).toEqual([line]);
    }
  );

  it.each([
    "it.skipIf(isCI)('a', () => {});",
    "test.skipIf(x)('a', () => {});",
    "describe.skipIf(x)('a', () => {});",
    "it.runIf(x)('a', () => {});",
    "test.describe.skip('a', () => {});",
    "describe.only('a', () => {});",
    "it.skip.each([1])('a', () => {});",
    "xtest('a', () => {});",
  ])('counts an added %s', line => {
    expect(added(line)).toEqual([['skip', line]]);
  });

  it.each(['expect(prefs.skip).toBe(3);', 'const skipped = list.skip;', 'edit.skip(1);'])(
    'does not count an added %s as a skip',
    line => {
      expect(added(line)).toEqual([]);
    }
  );
});

describe('parseNameStatus', () => {
  it('reads M, D and R records, an R carrying two paths, spaces intact', () => {
    const out =
      'M\0a b/x.test.ts\0D\0y.test.ts\0R087\0old dir/o.test.ts\0new dir/n.test.ts\0M\0z.ts\0';
    expect(parseNameStatus(out)).toEqual([
      { oldPath: 'a b/x.test.ts', newPath: 'a b/x.test.ts' },
      { oldPath: 'y.test.ts', newPath: 'y.test.ts' },
      { oldPath: 'old dir/o.test.ts', newPath: 'new dir/n.test.ts' },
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

describe('collectAssertionChanges renames (real git)', () => {
  it('is silent for a pure rename', () => {
    const { repo, base, file } = fixtureRepo();
    mkdirSync(join(repo, 'moved dir'));
    git(repo, 'mv', file, 'moved dir/renamed.test.ts');
    git(repo, 'commit', '-q', '-m', 'rename');
    expect(collectAssertionChanges(base, repo)).toEqual([]);
  });

  it('reports only the edits of a rename: a weakened assertion and a skip at the destination', () => {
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
      filler +
        "it.skipIf(false)('a', () => {\n  expect(a).toBeTruthy();\n  expect(b).toBe(2);\n});\n"
    );
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'rename and edit');
    const changes = collectAssertionChanges(grown, repo);
    expect(changes.map(c => [c.file, c.kind, c.text])).toEqual([
      [dest, 'removed', 'expect(a).toEqual({ k: 1 });'],
      [dest, 'skip', "it.skipIf(false)('a', () => {"],
    ]);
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
