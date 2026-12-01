import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { evaluateCommand, evaluateHook, readTargets, type Rule } from './shell-shape-guard.ts';

/**
 * Known-answer fixtures in both directions. A deny-guard fails silently, so every
 * rule has commands it must refuse and near neighbours it must allow
 * (LESSONS guard-word-split, mutation-actually-mutated). REPO has a space in it,
 * like this repo's own path.
 */
const REPO = '/Users/richardbeezley/AI Projects/myk9-platform';
const SHOW = `${REPO}/apps/myk9show`;

const TSC: Rule = 'tsc-solution-tsconfig';
const HEREDOC: Rule = 'heredoc-backslashes';
const ZSH: Rule = 'zsh-tied-variable';

/** [command, rule, cwd the hook reports] */
const REFUSE: Array<[string, Rule, string?]> = [
  // MYK9-2660
  ['cd apps/myk9show && tsc --noEmit -p tsconfig.json', TSC, REPO],
  ['pnpm exec tsc -p apps/myk9show/tsconfig.json', TSC, REPO],
  ['tsc --noEmit -p tsconfig.json', TSC, SHOW],
  ['tsc --noEmit --project tsconfig.json', TSC, SHOW],
  ['tsc --noEmit --project=tsconfig.json', TSC, SHOW],
  ['tsc -p apps/myk9show', TSC, REPO],
  ['tsc -p apps/myk9show/', TSC, REPO],
  ['npx tsc --noEmit -p apps/myk9show/tsconfig.json', TSC, REPO],
  ['pnpm tsc -p apps/myk9show/tsconfig.json', TSC, REPO],
  ['cd "apps/myk9show" && ./node_modules/.bin/tsc -p tsconfig.json', TSC, REPO],
  [`cd "${SHOW}" && tsc --noEmit -p tsconfig.json`, TSC, '/tmp'],
  [`tsc --noEmit -p "${SHOW}/tsconfig.json"`, TSC, '/tmp'],
  [`cd "${REPO}" && cd apps/myk9show && pnpm exec tsc --noEmit -p ./tsconfig.json`, TSC, '/'],
  ['pnpm --filter @myk9/show exec tsc --noEmit -p tsconfig.json', TSC, REPO],
  ['pnpm -C apps/myk9show exec tsc -p tsconfig.json', TSC, REPO],
  ['tsc --noEmit', TSC, SHOW],
  ['FOO=1 tsc -p tsconfig.json', TSC, SHOW],
  // Review round 1: pnpm spellings, nearest tsconfig, subshell scope
  ['pnpm --dir=apps/myk9show exec tsc --noEmit', TSC, REPO],
  ['pnpm --filter ./apps/myk9show exec tsc --noEmit', TSC, REPO],
  ['pnpm --filter=./apps/myk9show exec tsc --noEmit', TSC, REPO],
  ['tsc --noEmit', TSC, `${SHOW}/src`],
  ['(cd ../.. && pwd); tsc --noEmit', TSC, SHOW],
  [`(cd /tmp); (cd ..); cd "apps/myk9show" && tsc --noEmit -p tsconfig.json`, TSC, REPO],
  // MYK9-2663: heredoc to an interpreter, body holds a backslash
  ["node <<'EOF'\nconst re = /\\d+/;\nEOF", HEREDOC],
  ["python3 - <<'EOF'\nprint(re.sub(r'\\d', '', s))\nEOF", HEREDOC],
  ["python <<EOF\nprint('a\\nb')\nEOF", HEREDOC],
  ['deno run - <<EOF\nconsole.log("\\t")\nEOF', HEREDOC],
  ['python3.12 - <<EOF\nx = "\\\\"\nEOF', HEREDOC],
  ["node - <<'EOF'\nconst p = 'C:\\\\x';\nEOF", HEREDOC],
  [`cd "${REPO}" && node <<'EOF'\nfs.readFileSync(/a\\.b/)\nEOF`, HEREDOC],
  ["/usr/bin/node <<-'EOF'\n\tconst re = /\\s/;\n\tEOF", HEREDOC],
  // MYK9-2663: zsh tied variables
  ['git worktree list | while read -r path branch; do echo $path; done', ZSH],
  ['read path', ZSH],
  ['read -r path', ZSH],
  ['read -r wtdir path', ZSH],
  ['IFS= read -r path', ZSH],
  ['read -r cdpath', ZSH],
  ['read fpath', ZSH],
  ['read -r manpath', ZSH],
  ['read PATH', ZSH],
  ['read -p "prompt: " path', ZSH],
  ['read -rp "prompt: " path', ZSH],
  ['read path?"prompt "', ZSH],
  ['read -a path', ZSH],
  ['read -- path', ZSH],
  ['read -t path', ZSH],
  ['read -k path', ZSH],
  ['read -p path', ZSH],
  ['read -r wtdir <<< "$line"\nread -r path', ZSH],
  ['read -r path<<<"$line"', ZSH],
  ['for path in a b c; do echo $path; done', ZSH],
  ['for cdpath in a b; do echo; done', ZSH],
  [`cd "${REPO}" && for path in $(ls); do echo $path; done`, ZSH],
  ['select path in a b; do break; done', ZSH],
];

const ALLOW: Array<[string, string?]> = [
  // MYK9-2660
  ['tsc -p tsconfig.app.json', SHOW],
  ['tsc --noEmit -p tsconfig.app.json', SHOW],
  ['tsc --build', SHOW],
  ['tsc -b', SHOW],
  ['tsc --build tsconfig.json', SHOW],
  ['tsc --noEmit -p scripts/backup/tsconfig.json', REPO],
  ['cd scripts/backup && tsc --noEmit -p tsconfig.json', REPO],
  ['pnpm exec tsc -p tsconfig.json', REPO],
  ['tsc --noEmit -p tsconfig.json', REPO],
  ['pnpm exec tsc -p apps/myk9show/tsconfig.app.json', REPO],
  ['cd apps/myk9show && tsc --noEmit -p tsconfig.node.json', REPO],
  ['tsc --noEmit src/a.ts', SHOW],
  ['tsc --version', SHOW],
  ['pnpm typecheck', REPO],
  ['pnpm --filter @myk9/show typecheck:app', REPO],
  ['pnpm --filter @myk9/show exec tsc --noEmit -p tsconfig.app.json', REPO],
  ['cd apps/myk9show && pnpm typecheck', REPO],
  ['tsc -p apps/myk9show-extras/tsconfig.json', REPO],
  [`cd "${REPO}" && echo "tsc -p apps/myk9show/tsconfig.json"`, SHOW],
  [`grep -rn 'tsc -p tsconfig.json' "${SHOW}/src"`, SHOW],
  [`git commit -m "docs: never tsc -p tsconfig.json"`, SHOW],
  [`cd "${SHOW}" && cd ../.. && tsc --noEmit -p tsconfig.json`, REPO],
  // Review round 1
  ['(cd apps/myk9show && pnpm typecheck); tsc --noEmit -p tsconfig.json', REPO],
  ['(cd apps/myk9show); tsc --noEmit -p tsconfig.json', REPO],
  ['pnpm --dir=apps/myk9show exec tsc --noEmit -p tsconfig.app.json', REPO],
  ['pnpm --filter ./apps/myk9show exec tsc --noEmit -p tsconfig.app.json', REPO],
  ['pnpm --filter ./scripts/backup exec tsc --noEmit', REPO],
  ['read -r wtdir <<< "$line"\nread -r other', undefined],
  ['for Path in a b; do echo; done'],
  ['read -r Path'],
  ['read -t 5 wtdir'],
  // MYK9-2663
  ["cat > file.txt <<'EOF'\nregex \\d+ and C:\\path\nEOF"],
  ["cat <<'EOF' > f.ts\nconst re = /\\d+/;\nEOF"],
  ['git commit -F - <<EOF\nfix: handle \\n in names\nEOF'],
  ['cat <<EOF | node\nconsole.log("\\t")\nEOF'],
  ['node <<EOF\nconsole.log(1 + 1)\nEOF'],
  ["python3 - <<'EOF'\nprint('hello')\nEOF"],
  ['node script.js'],
  ['node -e "console.log(1)"'],
  ['echo node <<EOF\n\\d\nEOF'],
  ['read -r wtdir'],
  ['read -r wtdir branch'],
  ['IFS= read -r line'],
  ['read -r -p "path: " answer'],
  ['read -rp "path: " answer'],
  ['read -n 1 -u 3 reply'],
  ['read "wtdir"'],
  ['git worktree list | while read -r wtdir branch; do echo "$wtdir"; done'],
  ['for wtdir in a b; do echo $wtdir; done'],
  ['for p in "$path"; do echo $p; done'],
  ['echo "read path"'],
  ['echo for path in a b'],
  ['grep -rn "read -r path" docs'],
  [`cd "${REPO}" && read -r wtdir`],
];

describe('evaluateCommand refuses', () => {
  it.each(REFUSE)('%s', (command, rule, cwd) => {
    expect(evaluateCommand(command, cwd)).toEqual({ deny: true, rule });
  });
});

describe('evaluateCommand allows', () => {
  it.each(ALLOW)('%s', (command, cwd) => {
    expect(evaluateCommand(command, cwd)).toEqual({ deny: false });
  });
});

describe('readTargets', () => {
  it('reads variable names past flags and their values', () => {
    expect(readTargets(['-r', 'a', 'b'])).toEqual(['a', 'b']);
    expect(readTargets(['-rp', 'prompt', 'a'])).toEqual(['a']);
    expect(readTargets(['-n3', 'a'])).toEqual(['a']);
    expect(readTargets(['-a', 'arr'])).toEqual(['arr']);
    expect(readTargets(['v?prompt'])).toEqual(['v']);
  });
});

describe('evaluateHook', () => {
  it('ignores tools other than Bash', () => {
    expect(evaluateHook({ tool_name: 'Read', tool_input: { command: 'read path' } })).toEqual({
      deny: false,
    });
  });

  it('judges a payload with no tool_name, as Codex sends it', () => {
    expect(evaluateHook({ tool_input: { command: 'read -r path' } })).toEqual({
      deny: true,
      rule: ZSH,
    });
  });

  it.each([{}, { tool_name: 'Bash' }, { tool_name: 'Bash', tool_input: { command: 42 } }])(
    'allows a payload with no command string: %o',
    payload => {
      expect(evaluateHook(payload)).toEqual({ deny: false });
    }
  );

  it('resolves a relative project against the payload cwd, a path with a space included', () => {
    const base = { tool_name: 'Bash', tool_input: { command: 'tsc --noEmit -p tsconfig.json' } };
    expect(evaluateHook({ ...base, cwd: SHOW })).toEqual({ deny: true, rule: TSC });
    expect(evaluateHook({ ...base, cwd: REPO })).toEqual({ deny: false });
  });
});

describe('the hook as Claude Code and Codex run it (exit 2 blocks, stderr is the reason)', () => {
  const script = join(import.meta.dirname, 'shell-shape-guard.ts');
  const run = (stdin: string) =>
    spawnSync(
      'node',
      ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script],
      { input: stdin, encoding: 'utf8' }
    );
  const runPayload = (payload: unknown) => run(JSON.stringify(payload));

  it('exits 2 with a reason naming the command to run instead', () => {
    const r = runPayload({
      tool_name: 'Bash',
      cwd: SHOW,
      tool_input: { command: 'tsc --noEmit -p tsconfig.json' },
    });
    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('pnpm typecheck');
    expect(r.stderr).toContain('typecheck:app');
    expect(r.stderr).toContain('rule: tsc-solution-tsconfig');
  });

  it('blocks a Codex payload, which carries no tool_name', () => {
    const r = runPayload({ cwd: SHOW, tool_input: { command: 'tsc --noEmit' } });
    expect(r.status).toBe(2);
  });

  it('tells the agent to use the Edit or Write tool for a backslash heredoc', () => {
    const r = runPayload({
      tool_name: 'Bash',
      tool_input: { command: "node <<'EOF'\n/\\d/\nEOF" },
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('Edit or Write tool');
  });

  it('tells the agent to rename the variable for a tied zsh name', () => {
    const r = runPayload({ tool_name: 'Bash', tool_input: { command: 'read -r path' } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('Rename the variable');
  });

  it('exits 0 with no output for an allowed command', () => {
    const r = runPayload({ tool_name: 'Bash', tool_input: { command: 'read -r wtdir' } });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
  });

  it.each(['', 'not json', '[1,', 'null'])('fails open on bad stdin: %j', stdin => {
    expect(run(stdin).status).toBe(0);
  });
});
