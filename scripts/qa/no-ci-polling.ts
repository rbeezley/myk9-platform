/**
 * PreToolUse guard: refuse foreground Bash commands that wait on CI by hand.
 *
 * Why this exists (MYK9-1481). CLAUDE.md Gates step 4 already says to use
 * `scripts/qa/watch-pr-checks.sh` and never hand-poll, but that rule is a
 * sentence. Local Claude Code transcripts for 2026-09-01..10-29 hold 3,674
 * `sleep N` calls (41 h of a blocked session) and 3,207 `gh run view/watch`
 * calls, against 1,365 runs of the watcher. A program enforces what a sentence
 * only asks for.
 *
 * What it refuses, only when the command runs in the FOREGROUND:
 *   - `sleep` of SLEEP_LIMIT_SECONDS or more, or of a length it cannot read
 *   - any `sleep` inside a `while`/`until`/`for` loop body (a poll loop at any interval)
 *   - `gh run watch`, and `gh pr checks --watch`
 * It judges the simple commands of the command line itself, nothing nested.
 * Accepted misses, by design (two Codex rounds on #3384 showed each nested form
 * reopens the parser, and the transcripts show agents poll with top-level sleeps
 * and loops, not these): a sleep inside double-quoted `$(...)` or backticks,
 * `bash -c '...'`, a heredoc body (always data), xargs, find -exec, sudo, ssh,
 * and a gh flag between command levels (`gh run --repo x watch`: 0 of 3,937
 * gh run/pr calls in the transcripts, Codex round 3).
 * One accepted false deny: a sleep sent to a shell background job with `&`
 * (`sleep 60 >/dev/null 2>&1 &`) is refused although the shell does not wait
 * for it. Reading `&` would also have to catch a later `wait`; 0 of 4,892
 * foreground sleep calls in the transcripts use the form, and
 * run_in_background is the way to wait (MYK9-1492, Codex re-review).
 * A command with `run_in_background: true` is always allowed: that is the
 * endorsed way to wait, and the harness notifies the session when it exits.
 * One `gh pr checks <pr>` read, `gh run view --log-failed`, and a `sleep`
 * inside a script file the agent runs are all allowed.
 *
 * The hook fails OPEN: if this script cannot run, Claude Code treats the
 * non-zero, non-2 exit as a non-blocking error and the command proceeds. That
 * is deliberate for a cost guard; it must never stop a session from working.
 *
 * Tokenizing is quote-aware: this repo lives under "AI Projects", and a guard
 * that splits on whitespace misreads every path in it (LESSONS guard-word-split).
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { simpleCommands, tokenize } from './shell-tokenize.ts';

// The tokenizer moved to shell-tokenize.ts (shared with shell-shape-guard.ts); re-exported for the tests.
export { tokenize };

/** Sleeps at least this long in the foreground are refused. */
export const SLEEP_LIMIT_SECONDS = 10;

export const DENY_REASON =
  'Waiting on CI in the foreground blocks this session (MYK9-1481). ' +
  'Run `bash scripts/qa/watch-pr-checks.sh <pr>` with run_in_background: true and you are notified when it exits, ' +
  'or use Monitor for any other condition. A single `gh pr checks <pr>` read is still allowed.';

export interface Verdict {
  deny: boolean;
  /** Which rule fired, for tests and the deny message. */
  rule?: 'sleep' | 'sleep-in-loop' | 'gh-run-watch' | 'gh-pr-checks-watch';
}

const UNIT_SECONDS: Record<string, number> = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };

/** Total seconds a `sleep` argument list waits, or null when any argument is unreadable (a variable). */
export function sleepSeconds(args: string[]): number | null {
  let total = 0;
  for (const arg of args) {
    const m = /^(\d+(?:\.\d+)?|\.\d+)([smhd]?)$/.exec(arg);
    if (!m) return null;
    total += Number(m[1]) * (UNIT_SECONDS[m[2] ?? ''] ?? 1);
  }
  return total;
}

/** `gh [-R repo] <group> <sub> ...` → the words after the global flags. */
function ghArgs(words: string[]): string[] {
  const rest = words.slice(1);
  while (rest[0]?.startsWith('-')) {
    const flag = rest.shift();
    if ((flag === '-R' || flag === '--repo') && rest.length) rest.shift();
  }
  return rest;
}

export function evaluateCommand(command: string): Verdict {
  for (const { words, inLoop } of simpleCommands(tokenize(command))) {
    const name = (words[0] ?? '').split('/').pop();
    if (name === 'sleep') {
      if (inLoop) return { deny: true, rule: 'sleep-in-loop' };
      const seconds = sleepSeconds(words.slice(1));
      if (seconds === null || seconds >= SLEEP_LIMIT_SECONDS) return { deny: true, rule: 'sleep' };
    }
    if (name === 'gh') {
      const [group, sub, ...rest] = ghArgs(words);
      if (group === 'run' && sub === 'watch') return { deny: true, rule: 'gh-run-watch' };
      if (
        group === 'pr' &&
        sub === 'checks' &&
        rest.some(w => w === '--watch' || w.startsWith('--watch='))
      )
        return { deny: true, rule: 'gh-pr-checks-watch' };
    }
  }
  return { deny: false };
}

export interface HookInput {
  tool_name?: string;
  tool_input?: { command?: unknown; run_in_background?: unknown };
}

export function evaluateHook(input: HookInput): Verdict {
  if (input.tool_name !== 'Bash') return { deny: false };
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return { deny: false };
  if (input.tool_input?.run_in_background === true) return { deny: false };
  return evaluateCommand(command);
}

function main(): number {
  const input = JSON.parse(readFileSync(0, 'utf8')) as HookInput;
  const verdict = evaluateHook(input);
  if (verdict.deny) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `${DENY_REASON} (rule: ${verdict.rule})`,
        },
      })
    );
  }
  return 0;
}

// Run only as a CLI, so the test file can import the exports without side effects.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
