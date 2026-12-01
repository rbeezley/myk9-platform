/**
 * Assertion changes in existing tests (MYK9-2657). Reads the diff of test files
 * that already existed on the base and lists every removed or changed line that
 * holds an assertion, beside the lines added in the same hunk, plus every added
 * skip. Information for the reviewer: nothing here fails a gate or raises a tier.
 *
 * The parser is pure (`parseFileDiff` takes diff text), and git is only ever
 * run through `execFileSync` with an argument array, so a path containing a
 * space (this repo's own does) never passes through a shell or a word split.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export interface AssertionChange {
  file: string;
  /** Line in the OLD file for a removed assertion; line in the NEW file for a skip. */
  line: number;
  kind: 'removed' | 'skip';
  text: string;
  /** Unmatched lines added in the same hunk, trimmed (empty for a skip). */
  added: string[];
}

export const REPORT_HEADING = 'Assertions removed, changed or skipped';
const MAX_ENTRIES = 60;
const MAX_ADDED_SHOWN = 4;

const TEST_FILE_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/;
// A matcher on its own continuation line (`.toEqual(...)` after a wrapped `expect(x)`) counts too.
const ASSERTION_PATTERN =
  /\bexpect\s*\(|\bassert\b|\bassert[A-Z_]\w*\s*\(|^\.(?:not\.|resolves\.|rejects\.)*to[A-Z]\w*\s*\(/;
// `.only` silently skips every sibling test, so it is a skip too.
const SKIP_PATTERN = /\.(skip|todo|fixme|only)\b|\b(xit|xdescribe|xtest)\s*\(/;
const HUNK_PATTERN = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function isTestFile(file: string): boolean {
  return TEST_FILE_PATTERN.test(file);
}

interface Hunk {
  removed: { line: number; text: string }[];
  added: { line: number; text: string }[];
}

function parseHunks(diff: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  for (const raw of diff.split('\n')) {
    const header = HUNK_PATTERN.exec(raw);
    if (header) {
      current = { removed: [], added: [] };
      hunks.push(current);
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      continue;
    }
    // Everything before the first hunk is the file header (`--- a/x`, `+++ b/x`).
    if (!current) continue;
    if (raw.startsWith('-')) current.removed.push({ line: oldLine++, text: raw.slice(1) });
    else if (raw.startsWith('+')) current.added.push({ line: newLine++, text: raw.slice(1) });
  }
  return hunks;
}

function tally(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

/** Consume one occurrence of `key`; true when one was available. */
function take(counts: Map<string, number>, key: string): boolean {
  const left = counts.get(key) ?? 0;
  if (left === 0) return false;
  counts.set(key, left - 1);
  return true;
}

/**
 * `diff` is `git diff -U0` output for ONE file. A removed line whose trimmed
 * text also appears among the file's added lines is a move or a reformat, not a
 * change, and is dropped; the same rule drops an added skip that was already
 * there. Multiset matching, so two identical removals need two identical adds.
 */
export function parseFileDiff(file: string, diff: string): AssertionChange[] {
  const hunks = parseHunks(diff);
  const addedPool = tally(hunks.flatMap(h => h.added.map(a => a.text.trim())));
  const removedPool = tally(hunks.flatMap(h => h.removed.map(r => r.text.trim())));
  const changes: AssertionChange[] = [];
  for (const hunk of hunks) {
    const hunkChanges: AssertionChange[] = [];
    for (const removed of hunk.removed) {
      const text = removed.text.trim();
      if (!ASSERTION_PATTERN.test(text) || take(addedPool, text)) continue;
      hunkChanges.push({ file, line: removed.line, kind: 'removed', text, added: [] });
    }
    // Show each removal beside what the hunk added in its place (skips are listed on their own).
    const beside = hunk.added
      .map(a => a.text.trim())
      .filter(text => text && !SKIP_PATTERN.test(text))
      .slice(0, MAX_ADDED_SHOWN);
    for (const change of hunkChanges) change.added = beside;
    changes.push(...hunkChanges);
    for (const added of hunk.added) {
      const text = added.text.trim();
      if (!SKIP_PATTERN.test(text) || take(removedPool, text)) continue;
      changes.push({ file, line: added.line, kind: 'skip', text, added: [] });
    }
  }
  return changes;
}

/** Modified test files and their diffs against `base...HEAD`. NUL-safe names, no shell. */
export function collectAssertionChanges(base: string, cwd?: string): AssertionChange[] {
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = git([
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    // M and D: a deleted test file takes every assertion it held with it.
    '--diff-filter=MD',
    `${base}...HEAD`,
  ])
    .split('\0')
    .filter(file => file && isTestFile(file));
  return names.flatMap(file =>
    parseFileDiff(
      file,
      git(['diff', '-U0', '--no-color', '--no-renames', `${base}...HEAD`, '--', file])
    )
  );
}

/** The list for a person. Empty string when there is nothing to report. */
export function formatReport(changes: readonly AssertionChange[]): string {
  if (changes.length === 0) return '';
  const lines = [`${REPORT_HEADING} (information for the reviewer; never fails the gate):`];
  for (const change of changes.slice(0, MAX_ENTRIES)) {
    lines.push(
      `- ${change.file}:${change.line} ${change.kind === 'removed' ? 'removed' : 'added skip'}: ${change.text}`
    );
    for (const added of change.added) lines.push(`    added in the same hunk: ${added}`);
  }
  if (changes.length > MAX_ENTRIES) lines.push(`- ...and ${changes.length - MAX_ENTRIES} more`);
  return lines.join('\n');
}

/** The reviewer-prompt paragraph (criterion 3). Empty string when there is nothing to report. */
export function formatPromptSection(changes: readonly AssertionChange[]): string {
  const report = formatReport(changes);
  if (!report) return '';
  return [
    'Assertion changes in tests that already existed on the base. This list is information, not a finding by itself.',
    'For EACH entry, say whether the behaviour change it implies was intended, and whether the production code still has the behaviour the old assertion pinned. Report an unintended or unexplained weakening as a normal finding.',
    '',
    report,
  ].join('\n');
}

/** Escape for a TOML basic string on one line, for `codex -c developer_instructions="..."`. */
export function tomlEscape(text: string): string {
  return (
    text
      // Control characters other than tab and newline are invalid in a TOML string.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\t/g, '\\t')
      .replace(/\n/g, '\\n')
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv;
  const baseIndex = argv.indexOf('--base');
  const base = baseIndex === -1 ? 'origin/main' : (argv[baseIndex + 1] ?? 'origin/main');
  try {
    const changes = collectAssertionChanges(base);
    if (argv.includes('--prompt-toml'))
      process.stdout.write(tomlEscape(formatPromptSection(changes)));
    else if (argv.includes('--prompt')) process.stdout.write(formatPromptSection(changes));
    else {
      const report = formatReport(changes);
      if (report) console.log(report);
    }
  } catch (error) {
    // Information only: a failure to compute it must never block a review.
    console.error(
      `assertion-diff: could not read the diff (${(error as Error).message.split('\n')[0]})`
    );
  }
}
