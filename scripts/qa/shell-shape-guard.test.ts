import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { tokenize } from './shell-tokenize.ts';
import { evaluateCommand, evaluateHook, readTargets, type Rule } from './shell-shape-guard.ts';

/**
 * Known-answer fixtures in both directions. A deny-guard fails silently, so every
 * rule has commands it must refuse and near neighbours it must allow
 * (LESSONS guard-word-split, mutation-actually-mutated). REPO has a space in it,
 * like this repo's own path.
 */
const REPO = '/Users/richardbeezley/AI Projects/myk9-platform';
const SHOW = `${REPO}/apps/myk9show`;

const HEREDOC: Rule = 'heredoc-backslashes';
const ZSH: Rule = 'zsh-tied-variable';

/** [command, rule] */
const REFUSE: Array<[string, Rule]> = [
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
  // Glued redirections end the word: the variable is judged, not `path<paths.txt`
  ['read -r path<paths.txt', ZSH],
  ['read -r path </dev/null', ZSH],
  ['while read -r path; do echo; done<paths.txt', ZSH],
  ['read -r path>out.log', ZSH],
  ['read -r path 2>&1', ZSH],
  ['read -r path&>out.log', ZSH],
  ['read -r path>>out.log', ZSH],
  ['for path in a b c; do echo $path; done', ZSH],
  ['for cdpath in a b; do echo; done', ZSH],
  [`cd "${REPO}" && for path in $(ls); do echo $path; done`, ZSH],
  ['select path in a b; do break; done', ZSH],
];

const ALLOW: Array<[string]> = [
  ['read -r wtdir <<< "$line"\nread -r other'],
  ['for Path in a b; do echo; done'],
  ['read -r Path'],
  ['read -t 5 wtdir'],
  ['read -r wtdir<f'],
  ['read -r wtdir<paths.txt'],
  ['read -r wtdir 2>&1'],
  ['read -r wtdir&>out.log'],
  ['read -r wtdir>>out.log'],
  ['echo path>out.log'],
  ['echo "read -r path<f"'],
  ['echo "a<b" path'],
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
  it.each(REFUSE)('%s', (command, rule) => {
    expect(evaluateCommand(command)).toEqual({ deny: true, rule });
  });
});

describe('evaluateCommand allows', () => {
  it.each(ALLOW)('%s', command => {
    expect(evaluateCommand(command)).toEqual({ deny: false });
  });
});

describe('tokenize redirections', () => {
  const words = (c: string) => tokenize(c).map(t => t.text);
  it('splits an unquoted redirection from the word before it', () => {
    expect(words('read -r path<paths.txt')).toEqual(['read', '-r', 'path', '<', 'paths.txt']);
    expect(words('cmd arg>out.log')).toEqual(['cmd', 'arg', '>', 'out.log']);
    expect(words('cmd 2>&1')).toEqual(['cmd', '2>&', '1']);
    expect(words('cmd&>out.log')).toEqual(['cmd', '&>', 'out.log']);
    expect(words('cmd>>out.log')).toEqual(['cmd', '>>', 'out.log']);
  });
  it('keeps a quoted or escaped < or > inside its word', () => {
    expect(words('echo "a<b"')).toEqual(['echo', 'a<b']);
    expect(words("echo 'a>b'")).toEqual(['echo', 'a>b']);
    expect(words('echo a\\>b')).toEqual(['echo', 'a>b']);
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

  it('blocks a Codex payload, which carries no tool_name', () => {
    const r = runPayload({ cwd: SHOW, tool_input: { command: 'read -r path' } });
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
