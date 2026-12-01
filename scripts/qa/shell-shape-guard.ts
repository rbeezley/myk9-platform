/**
 * PreToolUse guard: refuse two Bash command shapes that fail silently here.
 * Each one is a lesson that was a sentence in CLAUDE.md; this is the program.
 *
 *   heredoc-backslashes (MYK9-2663): a heredoc to `node`, `python`, `python3`
 *     or `deno` whose body holds a backslash. The harness loses one level of
 *     backslashes there and the edit still reports success.
 *   zsh-tied-variable (MYK9-2663): `read` assigning to, or `for`/`select`
 *     looping over, `path`, `cdpath`, `fpath` or `manpath` (any case). In zsh they
 *     are tied to the command search path, so every later command fails with exit 0.
 *
 * Judged like no-ci-polling.ts: the simple commands of the command line itself,
 * nothing nested (`bash -c '...'`, `$(...)` inside double quotes, `xargs`, `ssh`
 * are accepted misses). A heredoc piped elsewhere (`cat <<EOF | node`) feeds the
 * first command, not node, so it is allowed. Fails OPEN: bad stdin or any
 * error exits 0; a deny is exit 2 with the reason on stderr, the contract both Claude Code and Codex use.
 *
 * Tokenizing is quote-aware (shell-tokenize.ts): this repo lives under
 * "AI Projects", and a guard that splits on whitespace misreads every path in it
 * (LESSONS guard-word-split).
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { scan, simpleCommands } from './shell-tokenize.ts';

export type Rule = 'heredoc-backslashes' | 'zsh-tied-variable';

export interface Verdict {
  deny: boolean;
  rule?: Rule;
}

export const REASONS: Record<Rule, string> = {
  'heredoc-backslashes':
    'A node/python/deno heredoc loses one level of backslashes here and still reports success (MYK9-2663). ' +
    'Write the file with the Edit or Write tool, then run it.',
  'zsh-tied-variable':
    'In zsh, `path`, `cdpath`, `fpath` and `manpath` are tied to the command search path: assigning to one breaks every later command with exit 0 (MYK9-2663). ' +
    'Rename the variable (`wtdir`, `p`).',
};

const HEREDOC_INTERPRETERS = /^(node|deno|python[0-9.]*)$/;
// zsh parameter names are case-sensitive: only the exact lower- and uppercase spellings are tied.
const TIED_NAMES = new Set([
  'path',
  'cdpath',
  'fpath',
  'manpath',
  'PATH',
  'CDPATH',
  'FPATH',
  'MANPATH',
]);
const isTied = (name: string): boolean => TIED_NAMES.has(name);

const base = (word: string | undefined): string => (word ?? '').split('/').pop() ?? '';

type Shell = 'bash' | 'zsh';

/** Options of `read` that take a value; `-a`/`-A` take the array NAME, which is an assignment target. */
const READ_VALUE_FLAGS: Record<Shell, Set<string>> = {
  bash: new Set(['p', 'u', 'd', 'n', 'N', 't', 'i']),
  // zsh: `-p` is the valueless coprocess flag; `-t` and `-k` take a count only when one follows.
  zsh: new Set(['u', 'd']),
};
const ZSH_OPTIONAL_COUNT = new Set(['t', 'k']);

/** The variable names a `read` command assigns to, under one shell's option rules. */
export function readTargets(args: string[], shell: Shell = 'bash'): string[] {
  const targets: string[] = [];
  let i = 0;
  while (i < args.length) {
    const w = args[i] ?? '';
    i += 1;
    if (w === '--') {
      targets.push(...args.slice(i));
      break;
    }
    if (w.length > 1 && w.startsWith('-')) {
      for (let c = 1; c < w.length; c += 1) {
        const flag = w[c] ?? '';
        const last = c === w.length - 1;
        if (READ_VALUE_FLAGS[shell].has(flag)) {
          if (last) i += 1; // the value is the next word
          break; // otherwise the rest of the cluster is the value
        }
        if (shell === 'zsh' && ZSH_OPTIONAL_COUNT.has(flag)) {
          if (last && /^[0-9]+$/.test(args[i] ?? '')) i += 1;
          break;
        }
      }
      continue;
    }
    targets.push(w);
  }
  // zsh `read name?prompt`: only the part before `?` is the variable.
  return targets.map(t => t.split('?')[0] ?? t);
}

/** Bash and zsh disagree on which words are option values, so a name either one assigns counts. */
export function readAssignsTied(args: string[]): boolean {
  return (['bash', 'zsh'] as const).some(shell => readTargets(args, shell).some(isTied));
}

export function evaluateCommand(command: string): Verdict {
  const { tokens, heredocs } = scan(command);
  for (const { words, start } of simpleCommands(tokens)) {
    const name = base(words[0]);
    if (
      HEREDOC_INTERPRETERS.test(name) &&
      heredocs.some(h => h.cmdStart === start && h.body.includes('\\'))
    )
      return { deny: true, rule: 'heredoc-backslashes' };
    if (name === 'read' && readAssignsTied(words.slice(1)))
      return { deny: true, rule: 'zsh-tied-variable' };
    if ((name === 'for' || name === 'select') && isTied(words[1] ?? ''))
      return { deny: true, rule: 'zsh-tied-variable' };
  }
  return { deny: false };
}

export interface HookInput {
  tool_name?: string;
  tool_input?: { command?: unknown };
}

export function evaluateHook(input: HookInput): Verdict {
  // Codex sends no tool_name; the hook matcher already scopes both harnesses to Bash.
  if (input.tool_name !== undefined && input.tool_name !== 'Bash') return { deny: false };
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return { deny: false };
  return evaluateCommand(command);
}

/**
 * Claude Code and Codex both treat exit 2 as a block and show stderr as the reason. Any
 * other failure (bad stdin, a bug here) fails open with exit 0.
 */
function main(): number {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8')) as HookInput | null;
    const verdict = evaluateHook(input ?? {});
    if (verdict.deny && verdict.rule) {
      process.stderr.write(`${REASONS[verdict.rule]} (rule: ${verdict.rule})\n`);
      return 2;
    }
  } catch {
    // fail open
  }
  return 0;
}

// Run only as a CLI, so the test file can import the exports without side effects.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
