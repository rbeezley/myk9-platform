/**
 * PreToolUse guard: refuse three Bash command shapes that fail silently here.
 * Each one is a lesson that was a sentence in CLAUDE.md; this is the program.
 *
 *   tsc-solution-tsconfig (MYK9-2660): `tsc` whose project resolves to
 *     `apps/myk9show/tsconfig.json` (or that directory) without `--build`. That
 *     file is solution-style (`"files": []`), so tsc compiles an empty program and
 *     exits 0. The project is resolved against any `cd` earlier in the same command
 *     and the hook's own cwd, and `pnpm exec tsc`, `npx tsc` and
 *     `pnpm --filter @myk9/show exec tsc` are read as `tsc`. A bare `tsc` run from
 *     `apps/myk9show` (no `-p`, no source file) is the same empty program.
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

import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

import { scan, simpleCommands } from './shell-tokenize.ts';

export type Rule = 'tsc-solution-tsconfig' | 'heredoc-backslashes' | 'zsh-tied-variable';

export interface Verdict {
  deny: boolean;
  rule?: Rule;
}

export const REASONS: Record<Rule, string> = {
  'tsc-solution-tsconfig':
    '`tsc` on apps/myk9show/tsconfig.json typechecks nothing and exits 0 (solution-style, "files": []; MYK9-2660). ' +
    'Run `pnpm typecheck` for the gate, or `pnpm --filter @myk9/show typecheck:app` for a fast scoped check.',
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

/** Runners that put the next non-flag word in command position (`pnpm exec tsc`). */
const RUNNERS = new Set(['pnpm', 'npx', 'pnpx', 'yarn', 'npm', 'bunx']);
const RUNNER_SUBCOMMANDS = new Set(['exec', 'dlx', 'run', 'x']);
const DIR_FLAGS = new Set(['-C', '--dir', '--prefix']);
const FILTER_FLAGS = new Set(['--filter', '-F']);
const ATTACHED_DIR = /^--(?:dir|prefix)=(.*)$/;
const ATTACHED_FILTER = /^--filter=(.*)$/;

/** A pnpm filter is a package name or a path selector (`./apps/myk9show`). */
function filterDir(dir: string, selector: string): string {
  if (selector.startsWith('.') || selector.startsWith('/')) return posix.resolve(dir, selector);
  return FILTER_DIRS[selector] ?? dir;
}
/** Stand-in for the workspace root when only a package filter names the directory. */
const FILTER_DIRS: Record<string, string> = { '@myk9/show': '/workspace/apps/myk9show' };

interface TscRun {
  args: string[];
  cwd: string;
}

function tscRun(words: string[], cwd: string): TscRun | null {
  if (base(words[0]) === 'tsc') return { args: words.slice(1), cwd };
  if (!RUNNERS.has(base(words[0]))) return null;
  let dir = cwd;
  let i = 1;
  while (i < words.length) {
    const w = words[i] ?? '';
    const value = words[i + 1] ?? '';
    if (DIR_FLAGS.has(w)) {
      dir = posix.resolve(dir, value);
      i += 2;
    } else if (FILTER_FLAGS.has(w)) {
      dir = filterDir(dir, value);
      i += 2;
    } else if (ATTACHED_FILTER.test(w)) {
      dir = filterDir(dir, ATTACHED_FILTER.exec(w)?.[1] ?? '');
      i += 1;
    } else if (ATTACHED_DIR.test(w)) {
      dir = posix.resolve(dir, ATTACHED_DIR.exec(w)?.[1] ?? '');
      i += 1;
    } else if (w.startsWith('-') || RUNNER_SUBCOMMANDS.has(w)) {
      i += 1;
    } else {
      break;
    }
  }
  return base(words[i]) === 'tsc' ? { args: words.slice(i + 1), cwd: dir } : null;
}

const MYK9SHOW_PROJECT = /\/apps\/myk9show(\/tsconfig\.json)?$/;
const TSC_INFO_FLAGS = new Set(['-v', '--version', '-h', '--help', '--init', '--showConfig']);
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;

/** True when the nearest tsconfig.json above `cwd` is apps/myk9show's, with no nearer real project. */
function inheritsEmptySolution(cwd: string): boolean {
  for (let dir = cwd; ; dir = posix.dirname(dir)) {
    if (MYK9SHOW_PROJECT.test(dir)) return true;
    if (existsSync(posix.join(dir, 'tsconfig.json'))) return false;
    if (dir === '/') return false;
  }
}

/** True when this `tsc` run compiles the empty solution-style program of apps/myk9show. */
export function isEmptySolutionRun({ args, cwd }: TscRun): boolean {
  if (args.some(a => a === '-b' || a === '--build' || TSC_INFO_FLAGS.has(a))) return false;
  const projects: string[] = [];
  args.forEach((a, i) => {
    if (a === '-p' || a === '--project') projects.push(args[i + 1] ?? '');
    else if (a.startsWith('--project=')) projects.push(a.slice('--project='.length));
  });
  if (projects.length === 0) {
    // No -p: tsc walks up from the cwd to the nearest tsconfig.json unless source files are named.
    return inheritsEmptySolution(cwd) && !args.some(a => SOURCE_FILE.test(a));
  }
  return projects.some(p => MYK9SHOW_PROJECT.test(posix.resolve(cwd, p)));
}

export function evaluateCommand(command: string, startCwd = '/'): Verdict {
  const { tokens, heredocs } = scan(command);
  // A `cd` inside `( ... )` ends with the subshell: one cwd per enclosing paren, innermost first.
  const cwds = new Map<number, string>([[-1, posix.resolve('/', startCwd)]]);
  for (const { words, start, scopes } of simpleCommands(tokens)) {
    const name = base(words[0]);
    const scope = scopes.at(-1) ?? -1;
    const cwd =
      [...scopes]
        .reverse()
        .concat(-1)
        .map(s => cwds.get(s))
        .find(c => c !== undefined) ?? '/';
    if (name === 'cd') {
      const target = words.slice(1).find(w => !w.startsWith('-'));
      if (target) cwds.set(scope, posix.resolve(cwd, target));
      continue;
    }
    const run = tscRun(words, cwd);
    if (run && isEmptySolutionRun(run)) return { deny: true, rule: 'tsc-solution-tsconfig' };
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
  cwd?: unknown;
  tool_input?: { command?: unknown };
}

export function evaluateHook(input: HookInput): Verdict {
  // Codex sends no tool_name; the hook matcher already scopes both harnesses to Bash.
  if (input.tool_name !== undefined && input.tool_name !== 'Bash') return { deny: false };
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return { deny: false };
  return evaluateCommand(command, typeof input.cwd === 'string' ? input.cwd : '/');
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
