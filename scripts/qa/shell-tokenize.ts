/**
 * Quote-aware shell command tokenizer shared by the PreToolUse Bash guards
 * (`no-ci-polling.ts`, `shell-shape-guard.ts`).
 *
 * Extracted from no-ci-polling.ts so a second guard reuses the parser instead of
 * copying it (MYK9-2660, MYK9-2663). Tokenizing is quote-aware: this repo lives
 * under "AI Projects", and a guard that splits on whitespace misreads every path
 * in it (LESSONS guard-word-split).
 *
 * It does not expand anything; a guard only needs to know where one word ends
 * and the next begins. Heredoc bodies are data, not commands, so they are
 * skipped from the token stream, but each one is recorded with the simple
 * command it feeds so a guard can still judge the body.
 */

export type Token = { text: string; op: boolean };

/** A heredoc: the token index where its command starts, and its body text. */
export interface Heredoc {
  /** Index into `tokens` of the first token of the simple command the heredoc feeds. */
  cmdStart: number;
  delimiter: string;
  body: string;
}

export interface Scan {
  tokens: Token[];
  heredocs: Heredoc[];
}

/** Read a double-quoted string whose body starts at `from`: its text (data) and the index of the closing quote. */
function readDoubleQuoted(s: string, from: number): { text: string; end: number } {
  let text = '';
  let i = from;
  while (i < s.length && s[i] !== '"') {
    if (s[i] === '\\' && i + 1 < s.length) i += 1;
    text += s[i] ?? '';
    i += 1;
  }
  return { text, end: i };
}

// Unquoted `(`, `)` and backticks separate commands, so `(sleep 60)` and `echo $(sleep 60)` are still judged.
const OPERATORS = ['&&', '||', ';;', ';', '|', '&', '\n', '(', ')', '`'];

/**
 * The fd prefix of a redirection, or ''. Only an unquoted single digit counts: zsh reads
 * `sleep 60>/dev/null` as `sleep 60`, and `sleep "5">out` keeps its quoted 5 as a word.
 */
function fdPrefix(word: string, inWord: boolean, quoted: boolean): string {
  return inWord && !quoted && /^[0-9]$/.test(word) ? word : '';
}

/**
 * Split a shell command into words and control operators, honouring single
 * quotes, double quotes and backslash escapes, and collect its heredocs.
 * Heredoc bodies are skipped from the tokens: a file or commit message written
 * with `cat <<EOF` may contain `sleep 60` (pre-pass review, #3384).
 */
export function scan(command: string): Scan {
  const tokens: Token[] = [];
  const heredocs: Heredoc[] = [];
  const pending: Array<{ record: Heredoc; stripTabs: boolean }> = [];
  let word = '';
  let inWord = false;
  // A word with any quoted or escaped part is never an fd prefix (`sleep "60">/dev/null`).
  let wordQuoted = false;
  let i = 0;
  const flush = () => {
    if (inWord) tokens.push({ text: word, op: false });
    word = '';
    inWord = false;
    wordQuoted = false;
  };
  const skipHeredocBodies = () => {
    for (const { record, stripTabs } of pending) {
      const body: string[] = [];
      while (i < command.length) {
        const end = command.indexOf('\n', i);
        const stop = end === -1 ? command.length : end;
        const line = command.slice(i, stop);
        i = stop + 1;
        if ((stripTabs ? line.replace(/^\t+/, '') : line) === record.delimiter) break;
        body.push(line);
      }
      record.body = body.join('\n');
    }
    pending.length = 0;
  };
  while (i < command.length) {
    const ch = command[i];
    if (ch === "'") {
      const end = command.indexOf("'", i + 1);
      const stop = end === -1 ? command.length : end;
      word += command.slice(i + 1, stop);
      inWord = true;
      wordQuoted = true;
      i = stop + 1;
      continue;
    }
    if (ch === '"') {
      const quoted = readDoubleQuoted(command, i + 1);
      word += quoted.text;
      inWord = true;
      wordQuoted = true;
      i = quoted.end + 1;
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      if (command[i + 1] !== '\n') {
        word += command[i + 1];
        wordQuoted = true;
      }
      inWord = inWord || command[i + 1] !== '\n';
      i += 2;
      continue;
    }
    if (ch === '#' && !inWord) {
      while (i < command.length && command[i] !== '\n') i += 1;
      continue;
    }
    if (command.startsWith('<<<', i)) {
      // A here-string: its operand is the next word, never a heredoc delimiter.
      flush();
      tokens.push({ text: '<<<', op: false });
      i += 3;
      continue;
    }
    if (command.startsWith('<<', i)) {
      flush();
      i += 2;
      const stripTabs = command[i] === '-';
      if (stripTabs) i += 1;
      while (command[i] === ' ' || command[i] === '\t') i += 1;
      const m = /^(['"]?)([^\s'"<>;&|()`]+)\1/.exec(command.slice(i));
      if (m?.[2]) {
        let cmdStart = tokens.length;
        while (cmdStart > 0 && !tokens[cmdStart - 1]?.op) cmdStart -= 1;
        const record: Heredoc = { cmdStart, delimiter: m[2], body: '' };
        heredocs.push(record);
        pending.push({ record, stripTabs });
        i += m[0].length;
      }
      continue;
    }
    // Unquoted redirections (`>out`, `2>&1`, `&>f`, `>>f`, `<f`) end the word before them, so
    // `read -r path<paths.txt` judges `path` and the target is its own word. `2>&1` and
    // `&>file` are redirections, not the `&` operator. Only an unquoted single digit is an fd
    // prefix: zsh reads `sleep 60>/dev/null` as `sleep 60`, and a guard should see the 60.
    const redirect = /^(&>>?|>>|>&|<&|<>|[<>])/.exec(command.slice(i, i + 3))?.[0];
    if (redirect) {
      const fd = fdPrefix(word, inWord, wordQuoted);
      if (!fd) flush();
      word = '';
      inWord = false;
      wordQuoted = false;
      tokens.push({ text: fd + redirect, op: false });
      i += redirect.length;
      continue;
    }
    const op = OPERATORS.find(o => command.startsWith(o, i));
    if (op) {
      flush();
      tokens.push({ text: op, op: true });
      i += op.length;
      if (op === '\n') skipHeredocBodies();
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      flush();
      i += 1;
      continue;
    }
    word += ch;
    inWord = true;
    i += 1;
  }
  flush();
  return { tokens, heredocs };
}

export function tokenize(command: string): Token[] {
  return scan(command).tokens;
}

/** Words that open or continue a compound command; the real command follows them. */
const KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'do',
  'done',
  'while',
  'until',
  '!',
  '{',
  '}',
]);
/** Wrappers that run the rest of the words as the command, in the same foreground. */
const WRAPPERS = new Set(['command', 'exec', 'time', 'nohup', 'builtin']);

const LOOPS = new Set(['while', 'until', 'for', 'select']);

export interface SimpleCommand {
  words: string[];
  inLoop: boolean;
  /** Index into the token stream of this command's first token (matches `Heredoc.cmdStart`). */
  start: number;
}

/**
 * The simple commands in a token stream, each with redirections, leading keywords,
 * assignments and wrappers removed, and whether it sits inside a loop body. Loop
 * keywords count only in command position, so `echo while` opens nothing.
 */
export function simpleCommands(tokens: Token[]): SimpleCommand[] {
  const raw: Array<{ words: string[]; start: number }> = [];
  let current: string[] = [];
  let start = 0;
  tokens.forEach((t, index) => {
    if (t.op) {
      if (current.length) raw.push({ words: current, start });
      current = [];
      start = index + 1;
    } else {
      current.push(t.text);
    }
  });
  if (current.length) raw.push({ words: current, start });

  const loops: string[] = [];
  const commands: SimpleCommand[] = [];
  for (const { words, start: commandStart } of raw) {
    for (const w of words) {
      if (LOOPS.has(w)) loops.push(w);
      else if (w === 'done') loops.pop();
      else if (!KEYWORDS.has(w)) break;
    }
    const stripped = strip(withoutRedirections(words));
    if (stripped.length)
      commands.push({ words: stripped, inLoop: loops.length > 0, start: commandStart });
  }
  return commands;
}

/** Drop redirections (`>/dev/null`, `2>&1`, `> out.log`) so `sleep 2 >/dev/null` reads as `sleep 2`. */
function withoutRedirections(words: string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i] ?? '';
    if (/^(\d*[<>]{1,3}|&>>?)&?$/.test(w))
      i += 1; // operator alone: its target is the next word
    else if (!/^(\d*[<>]|&>)/.test(w)) kept.push(w);
  }
  return kept;
}

function strip(words: string[]): string[] {
  const at = (n: number): string => words[n] ?? '';
  let i = 0;
  while (i < words.length) {
    const w = at(i);
    if (KEYWORDS.has(w) || WRAPPERS.has(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      i += 1;
    } else if (w === 'env') {
      i += 1;
      while (i < words.length && (at(i).startsWith('-') || at(i).includes('='))) i += 1;
    } else if (w === 'timeout') {
      // `timeout [flags] DURATION cmd...`: the wait is the inner command's.
      i += 1;
      while (i < words.length && at(i).startsWith('-')) i += 1;
      i += 1;
    } else {
      break;
    }
  }
  return words.slice(i);
}
