/**
 * Lines a re-created function drops (MYK9-2798). For each `CREATE [OR REPLACE] FUNCTION`
 * in a migration this branch adds, finds the latest EARLIER migration that defines the
 * same function (same name, same number of arguments) and lists the lines that definition has
 * and the new one does not. Information for the reviewer: nothing here fails a gate or
 * raises a tier. A program cannot know which removals are intended; it can make a revert
 * visible before merge (LESSON replace-function-latest, #1484).
 *
 * The comparison is by trimmed line, so a reformat is noisy; that is accepted, not parsed
 * around. Git runs only through `execFileSync` with an argument array (this repo's own
 * path has a space in it).
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const REPORT_HEADING = 'Function lines dropped by a re-created function';
export const PREVIEW_MAX_LINES = 40;
const MIGRATIONS_DIR = 'supabase/migrations';

export interface FunctionDef {
  /** Lower-case name without `public.` or quotes. */
  name: string;
  /** Overload key from `normalizeSignature`, e.g. `2 args`. */
  signature: string;
  /** The argument list as written, comments dropped and whitespace collapsed; two spellings of one list may differ. */
  argText: string;
  /** The whole statement, `CREATE` through the closing `;`. */
  text: string;
  /** 1-based line of `CREATE` in its file. */
  startLine: number;
}

const HEADER = /\bcreate\s+(?:or\s+replace\s+)?function\s+((?:"?[\w]+"?\.)?"?[\w]+"?)\s*\(/gi;

/** Index of the `)` matching the `(` at `open`, or -1; parentheses inside comments do not count. */
function matchingParen(sql: string, open: number): number {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') {
      const nl = sql.indexOf('\n', i);
      if (nl === -1) return -1;
      i = nl;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return -1;
      i = end + 1;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** End (exclusive, after the `;`) of the statement that starts at `from`; dollar quotes, strings and comments skipped. */
function statementEnd(sql: string, from: number): number {
  for (let i = from; i < sql.length; i++) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') {
      const nl = sql.indexOf('\n', i);
      if (nl === -1) return sql.length;
      i = nl;
    } else if (c === "'") {
      i = sql.indexOf("'", i + 1);
      while (i !== -1 && sql[i + 1] === "'") i = sql.indexOf("'", i + 2);
      if (i === -1) return sql.length;
    } else if (c === '$') {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64))?.[0];
      if (tag) {
        const close = sql.indexOf(tag, i + tag.length);
        if (close === -1) return sql.length;
        i = close + tag.length - 1;
      }
    } else if (c === ';') return i + 1;
  }
  return sql.length;
}

const OUT_MODES = /^(?:out|table)\s+/i;

/** `--` and block comments removed from an argument list. */
function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, '');
}

/**
 * The overload key: how many input arguments the function takes (`0 args`, `2 args`). Types are
 * deliberately NOT compared: spellings (`timestamptz`), unnamed multi-word types and defaults
 * each broke a type-based key in review, and a count still separates real overloads. Two
 * overloads with the same count share a key; the latest definition of either is compared.
 */
export function normalizeSignature(rawArgs: string): string {
  const args = stripComments(rawArgs);
  let count = 0;
  let depth = 0;
  let quoted = false;
  let current = '';
  const flush = () => {
    const part = current.trim();
    if (part && !OUT_MODES.test(part)) count++;
    current = '';
  };
  for (const c of args) {
    if (c === "'") quoted = !quoted;
    if (!quoted && (c === '(' || c === '[')) depth++;
    if (!quoted && (c === ')' || c === ']')) depth--;
    if (c === ',' && depth === 0 && !quoted) flush();
    else current += c;
  }
  flush();
  return `${count} arg${count === 1 ? '' : 's'}`;
}

export function parseFunctionDefs(sql: string): FunctionDef[] {
  const defs: FunctionDef[] = [];
  HEADER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = HEADER.exec(sql))) {
    // A header inside a comment line is not a definition.
    const lineStart = sql.lastIndexOf('\n', match.index) + 1;
    if (/^\s*--/.test(sql.slice(lineStart, match.index + 1))) continue;
    const open = match.index + match[0].length - 1;
    const close = matchingParen(sql, open);
    if (close === -1) continue;
    const end = statementEnd(sql, close);
    const name = match[1]!
      .replace(/"/g, '')
      .replace(/^public\./i, '')
      .toLowerCase();
    defs.push({
      name,
      signature: normalizeSignature(sql.slice(open + 1, close)),
      argText: stripComments(sql.slice(open + 1, close))
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase(),
      text: sql.slice(match.index, end),
      startLine: sql.slice(0, match.index).split('\n').length,
    });
    HEADER.lastIndex = end;
  }
  return defs;
}

/** Sort key: the 14-digit timestamp, or a pre-2026 `NNN_` number placed before every timestamp. */
export function migrationKey(file: string): [number, number] | undefined {
  const base = file.split('/').pop() ?? file;
  const stamp = /^(\d{14})_/.exec(base);
  if (stamp) return [1, Number(stamp[1])];
  const old = /^(\d{1,6})_/.exec(base);
  return old ? [0, Number(old[1])] : undefined;
}

export function compareMigrations(a: string, b: string): number {
  const ka = migrationKey(a);
  const kb = migrationKey(b);
  if (!ka || !kb) return a < b ? -1 : a > b ? 1 : 0;
  return ka[0] - kb[0] || ka[1] - kb[1];
}

const NOISE = /^(?:begin|end|end if|end loop|else|then|loop|\$\$|\$\w*\$)\s*;?$/i;

interface BodyLine {
  line: number;
  text: string;
}

/** Significant lines of a definition: trimmed, whitespace-collapsed, no blank, comment-only or bare keyword lines. */
function significantLines(def: FunctionDef): BodyLine[] {
  const lines: BodyLine[] = [];
  def.text.split('\n').forEach((raw, i) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text || text.startsWith('--') || !/[A-Za-z0-9]/.test(text) || NOISE.test(text)) return;
    lines.push({ line: def.startLine + i, text });
  });
  return lines;
}

export interface DroppedLines {
  /** The new migration and the function it re-creates. */
  file: string;
  fn: string;
  signature: string;
  /** The earlier migration compared against; undefined when none could be matched. */
  comparedWith?: string;
  /** Lines (old file's numbering) the earlier definition has and this one lacks. */
  dropped: BodyLine[];
  /** Why no comparison was made, when `comparedWith` is undefined. */
  unmatched?: string;
}

export interface MigrationSource {
  file: string;
  sql: string;
}

/**
 * `added` are the migrations the branch adds; `all` is every migration (added ones included).
 * A function with no earlier definition at all is new and is not reported.
 */
export function compareAdded(
  added: readonly MigrationSource[],
  all: readonly MigrationSource[]
): DroppedLines[] {
  const parsed = all
    .map(m => ({ ...m, defs: parseFunctionDefs(m.sql) }))
    .sort((a, b) => compareMigrations(a.file, b.file));
  const results: DroppedLines[] = [];
  for (const migration of [...added].sort((a, b) => compareMigrations(a.file, b.file))) {
    const earlier = parsed.filter(p => compareMigrations(p.file, migration.file) < 0);
    const inFile = parseFunctionDefs(migration.sql);
    // Within one file, the last definition of a function is the one that stands.
    const latestInFile = new Map<string, FunctionDef>();
    for (const def of inFile)
      latestInFile.set(def.argText ? `${def.name}(${def.argText})` : def.name, def);
    for (const def of latestInFile.values()) {
      const earlierDefs = earlier.flatMap(p =>
        p.defs.filter(d => d.name === def.name).map(d => ({ file: p.file, def: d }))
      );
      const base = { file: migration.file, fn: def.name, signature: def.signature };
      if (earlierDefs.length === 0) continue;
      // Argument lists are compared as written, never parsed into types: when the lists this
      // function has had (earlier files and this one) are not all identical, which definition
      // is its predecessor is a guess, so the report says so instead of making one.
      const lists = new Set([
        ...earlierDefs.map(e => e.def.argText),
        ...inFile.filter(d => d.name === def.name).map(d => d.argText),
      ]);
      if (lists.size > 1) {
        results.push({
          ...base,
          dropped: [],
          unmatched: `${lists.size} different argument lists have been used for this name (overloads, or a changed signature), so it was not compared; earlier definitions: ${[...new Set(earlierDefs.map(e => e.file))].slice(-3).join(', ')}`,
        });
        continue;
      }
      const match = earlierDefs[earlierDefs.length - 1]!;
      const kept = new Map<string, number>();
      for (const l of significantLines(def)) kept.set(l.text, (kept.get(l.text) ?? 0) + 1);
      const dropped = significantLines(match.def).filter(l => {
        const left = kept.get(l.text) ?? 0;
        if (left === 0) return true;
        kept.set(l.text, left - 1);
        return false;
      });
      results.push({ ...base, comparedWith: match.file, dropped });
    }
  }
  return results;
}

export function formatReport(results: readonly DroppedLines[], maxLines = Infinity): string {
  const shown = results.filter(r => r.dropped.length > 0 || r.unmatched);
  if (shown.length === 0) return '';
  const out = [`${REPORT_HEADING} (information for the reviewer; never fails the gate):`];
  let budget = maxLines;
  for (const r of shown) {
    const title = `${r.fn}(${r.signature})`;
    if (r.unmatched) {
      out.push(`- ${r.file}: ${title}: could not match: ${r.unmatched}`);
      continue;
    }
    if (budget <= 0) {
      out.push(`- ${r.file}: ${title}: ${r.dropped.length} dropped line(s) not shown`);
      continue;
    }
    out.push(`- ${r.file}: ${title} drops ${r.dropped.length} line(s) from ${r.comparedWith}:`);
    for (const l of r.dropped.slice(0, budget)) out.push(`    ${l.line}: ${l.text}`);
    if (r.dropped.length > budget) out.push(`    ...and ${r.dropped.length - budget} more`);
    budget -= Math.min(budget, r.dropped.length);
  }
  return out.join('\n');
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Compare the migrations `base...HEAD` adds against every migration in the HEAD and base trees. */
export function collectDroppedLines(base: string, cwd = process.cwd()): DroppedLines[] {
  const addedNames = git(cwd, [
    'diff',
    '--name-only',
    '-z',
    '--diff-filter=A',
    `${base}...HEAD`,
    '--',
    MIGRATIONS_DIR,
  ])
    .split('\0')
    .filter(f => f.endsWith('.sql'));
  if (addedNames.length === 0) return [];
  const read = (ref: string, file: string): MigrationSource => ({
    file: file.split('/').pop() ?? file,
    sql: git(cwd, ['show', `${ref}:${file}`]),
  });
  const list = (ref: string): string[] =>
    git(cwd, ['ls-tree', '-r', '--name-only', '-z', ref, '--', MIGRATIONS_DIR])
      .split('\0')
      .filter(f => f.endsWith('.sql'));
  // A branch that diverged before the base gained a newer definition has not seen it yet, but
  // the merge will bring it in: predecessors come from the HEAD tree AND the base tree (HEAD's
  // copy wins when a file is on both).
  const all = new Map<string, MigrationSource>();
  for (const file of list(base)) all.set(file, read(base, file));
  for (const file of list('HEAD')) all.set(file, read('HEAD', file));
  return compareAdded(
    addedNames.map(f => read('HEAD', f)),
    [...all.values()]
  );
}

/** The bounded report review-tier prints. */
export function formatPreview(results: readonly DroppedLines[]): string {
  return formatReport(results, PREVIEW_MAX_LINES);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const at = process.argv.indexOf('--base');
  const base = at === -1 ? 'origin/main' : (process.argv[at + 1] ?? 'origin/main');
  try {
    const report = formatReport(collectDroppedLines(base));
    if (report) console.log(report);
  } catch (error) {
    // Information only: a failure to compute it must never block a review.
    console.error(
      `function-dropped-lines: could not read the migrations (${(error as Error).message.split('\n')[0]})`
    );
  }
}
