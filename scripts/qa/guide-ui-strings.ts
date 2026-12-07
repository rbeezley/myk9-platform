/**
 * MYK9-2397: fail when a user guide quotes UI text the app no longer has.
 *
 * Guides write UI labels in bold (**Show Desk**) or quotes ("N pending"). Each such span is
 * looked up, case-insensitively, whitespace-normalized and at word boundaries, in the app's string
 * literals and JSX text (apps/myk9show/src and packages/<pkg>/src, tests excluded; comments do not count). A span found nowhere fails with
 * `file:line`. Intentional non-UI quotes live in `guide-ui-strings.allowlist.json`.
 *
 * Known limits (a tripwire, not a proof; do not keep patching heuristics):
 *  - Quoted spans over 200 characters are skipped, and a straight-quote pair can mis-pair across a long quote.
 *  - A removed label can still pass if it survives in a type-only string, a template-literal type
 *    fragment, or a static fragment of an interpolated import()/require() path.
 *  - A punctuation-only label such as **?** is not checked.
 *  - A bold navigation path wrapped across lines reports every missing step at the opening line.
 * The real fix is checking guides against rendered app text (MYK9-2415). Hybrid, shrinking: the walk
 * in `guides/renderedTextWalk.spec.ts` records what the secretary screens render into
 * `docs/user-guides/rendered-text.json`. A quote found there is confirmed against the screen. A quote
 * found only in the source is "unwalked": it passes, but its count per guide may not grow beyond
 * `unwalkedBaseline` in the allowlist, and the baseline should drop when the walk reaches more quotes.
 * A quote found only in the record (not the source) is counted the same way against `renderedOnlyBaseline`,
 * because a committed record can outlive a label the app dropped.
 * The source heuristic goes when every baseline is 0.
 *
 * Usage: tsx scripts/qa/guide-ui-strings.ts   (exit 1 on any unmatched span)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export interface Allowlist {
  /** Quotes that are not UI (dog names, sample data, keys, registry names). */
  nonUi: string[];
  /**
   * Strings a guide still names that the app removed, scoped to the occurrences that exist now.
   * A new occurrence (another guide, or a higher count) fails. Fix the guide, then delete the entry.
   */
  knownDrift: DriftEntry[];
  /**
   * Per guide (repo-relative path), how many quotes are found only in the source, not on a walked
   * screen. A ratchet: more fails; fewer prints a note to lower it. A guide that is
   * absent has a baseline of 0.
   */
  unwalkedBaseline?: Record<string, number>;
  /**
   * Per guide, how many quotes are in the rendered record but not in the source. A stale record
   * can keep a label the app dropped, so growth fails like `unwalkedBaseline`. Absent means 0.
   */
  renderedOnlyBaseline?: Record<string, number>;
}

export interface DriftEntry {
  /** Guide path relative to the repo root, e.g. docs/user-guides/secretary-guide.md. */
  file: string;
  text: string;
  /** How many times the guide quotes it today. */
  count: number;
}

export interface Finding {
  file: string;
  line: number;
  text: string;
}

const SPAN_PATTERNS = [/\*\*([^*]+)\*\*/g, /"([^"]{1,200})"/g, /“([^”]{1,200})”/g];
const SKIP_EXT = /\.(test|spec)\.tsx?$|\.d\.ts$/;

/** Lowercase, straighten quotes, drop escapes and entities, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\\(['"`])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '__tests__' || name === 'test')
      continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !SKIP_EXT.test(name)) out.push(full);
  }
}

/** Strings that never render: module specifiers, require()/import() arguments, type positions. */
function isNonUiString(node: ts.Node): boolean {
  if (!ts.isStringLiteralLike(node)) return false;
  const parent = node.parent;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return true;
  if (ts.isExternalModuleReference(parent) || ts.isModuleDeclaration(parent)) return true;
  if (ts.isImportAttribute(parent)) return true;
  if (ts.isCallExpression(parent) && parent.arguments[0] === node) {
    const callee = parent.expression;
    if (callee.kind === ts.SyntaxKind.ImportKeyword) return true;
    if (ts.isIdentifier(callee) && callee.text === 'require') return true;
  }
  for (let n: ts.Node | undefined = parent; n; n = n.parent) {
    if (ts.isTypeNode(n)) return true;
    if (ts.isStatement(n)) break;
  }
  return false;
}

/** Every string literal, template static part, JSX text and JSX attribute string in a source file. */
export function collectStrings(fileName: string, text: string): string[] {
  const kind = fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (isNonUiString(node)) return;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      out.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The normalized UI strings of every source file under the given roots, one per line. */
export function buildCorpus(roots: string[]): string {
  const files: string[] = [];
  for (const root of roots) walk(root, files);
  const strings: string[] = [];
  for (const f of files) {
    for (const str of collectStrings(f, readFileSync(f, 'utf8'))) {
      const n = normalize(str);
      if (n) strings.push(n);
    }
  }
  return strings.join('\n');
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** True when `key` occurs in the corpus with no letter or digit touching either end. */
export function corpusHas(corpus: string, key: string): boolean {
  let from = 0;
  for (;;) {
    const at = corpus.indexOf(key, from);
    if (at === -1) return false;
    const before = at === 0 ? undefined : corpus[at - 1];
    const after = corpus[at + key.length];
    const startOk = !isWordChar(key[0]) || !isWordChar(before);
    const endOk = !isWordChar(key[key.length - 1]) || !isWordChar(after);
    if (startOk && endOk) return true;
    from = at + 1;
  }
}

/** Candidate label parts of a span: "A → B" is two labels; edge punctuation is not part. */
function labelParts(span: string): string[] {
  return span
    .split(/\s*→\s*|\s*->\s*|\s+>\s+/)
    .map(p => p.replace(/^[\s.,;:!?()"“”]+|[\s.,;:!?()"“”]+$/g, ''))
    .filter(p => p.length > 0);
}

interface Block {
  text: string;
  /** [start offset in text, 1-based guide line] for each source line of the block. */
  starts: [number, number][];
}

/**
 * Group guide lines into Markdown blocks so a span that wraps onto the next line (a soft break,
 * including after a blockquote "> " prefix) is one span. Headings, table rows, list items,
 * blank lines and fences end a block. Fenced code and the Status line are dropped.
 */
function toBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let cur: Block | undefined;
  let fenced = false;
  markdown.split('\n').forEach((raw, i) => {
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      cur = undefined;
      return;
    }
    // Image alt text and link targets are not UI quotes.
    const line = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\]\([^)]*\)/g, ']')
      .replace(/^\s*(?:>\s?)+/, '');
    if (fenced || /^\*\*Status:\*\*/.test(line)) {
      cur = undefined;
      return;
    }
    if (line.trim() === '') {
      cur = undefined;
      return;
    }
    const startsBlock = /^\s*(?:#{1,6}\s|\||[-*+]\s|\d+[.)]\s)/.test(line);
    if (!cur || startsBlock) {
      cur = { text: '', starts: [] };
      blocks.push(cur);
    }
    if (cur.text) cur.text += ' ';
    cur.starts.push([cur.text.length, i + 1]);
    cur.text += line.trim();
  });
  return blocks;
}

const lineAt = (block: Block, offset: number): number => {
  let line = block.starts[0]?.[1] ?? 1;
  for (const [start, l] of block.starts) if (start <= offset) line = l;
  return line;
};

export interface GuideStats {
  /** Quotes found in the source only, not in the rendered record. */
  unwalked: number;
  /** Quotes found in the rendered record but not in the source. */
  renderedOnly: number;
}

/** The role whose screens confirm a guide's quotes: a page another role walked proves nothing about it. */
export function guideRole(guideFile: string): string | undefined {
  if (/secretary-guide\.md$/.test(guideFile)) return 'secretary';
  if (/exhibitor-guide\.md$/.test(guideFile)) return 'exhibitor';
  if (/club-admin-guide\.md$/.test(guideFile)) return 'club-admin';
  if (/judge-steward-quickstart\.md$/.test(guideFile)) return 'judge';
  return undefined;
}

/**
 * The normalized lines of the rendered-text record, one per line (empty when there is none).
 * With `role`, only that role's screens count.
 */
export function renderedCorpus(json: string, role?: string): string {
  const record = JSON.parse(json) as { screens?: { role?: string; lines?: string[] }[] };
  const lines: string[] = [];
  for (const screen of record.screens ?? []) {
    if (role !== undefined && screen.role !== role) continue;
    for (const line of screen.lines ?? []) {
      const n = normalize(line);
      if (n) lines.push(n);
    }
  }
  return lines.join('\n');
}

export function checkGuide(
  file: string,
  markdown: string,
  corpus: string,
  allow: Allowlist,
  rendered = '',
  stats: GuideStats = { unwalked: 0, renderedOnly: 0 }
): Finding[] {
  const skip = new Set(allow.nonUi.map(normalize));
  const here = file.replace(/\\/g, '/');
  const budget = new Map<string, number>();
  for (const d of allow.knownDrift) {
    if (here === d.file || here.endsWith('/' + d.file)) {
      const k = normalize(d.text);
      budget.set(k, (budget.get(k) ?? 0) + d.count);
    }
  }
  // A guide's own headings are cross-references, not app UI.
  const headings = new Set(
    [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)].map(h =>
      normalize((h[1] ?? '').replace(/[*`]/g, ''))
    )
  );
  const findings: Finding[] = [];
  for (const block of toBlocks(markdown)) {
    for (const pattern of SPAN_PATTERNS) {
      for (const m of block.text.matchAll(pattern)) {
        for (const part of labelParts(m[1] ?? '')) {
          const key = normalize(part);
          if (skip.has(key) || headings.has(key)) continue;
          const inRendered = rendered !== '' && corpusHas(rendered, key);
          if (corpusHas(corpus, key)) {
            // On a walked screen and in the source: confirmed. Source only: not walked yet.
            if (!inRendered) stats.unwalked += 1;
            continue;
          }
          if (inRendered) {
            // The record is committed, so it can outlive a label the app dropped. Count it, so a
            // quote that moves here from the source (a rename) trips the baseline.
            stats.renderedOnly += 1;
            continue;
          }
          const left = budget.get(key) ?? 0;
          if (left > 0) {
            budget.set(key, left - 1);
            continue;
          }
          findings.push({ file, line: lineAt(block, m.index ?? 0), text: part });
        }
      }
    }
  }
  return findings;
}

export interface GuideRun {
  findings: Finding[];
  /** Repo-relative guide path to its unwalked quote count. */
  unwalked: Record<string, number>;
  /** Repo-relative guide path to its rendered-only quote count. */
  renderedOnly: Record<string, number>;
}

export function runGuides(
  guideDir: string,
  sourceRoots: string[],
  allow: Allowlist,
  rendered: string | ((guideFile: string) => string) = ''
): GuideRun {
  const corpus = buildCorpus(sourceRoots);
  const findings: Finding[] = [];
  const unwalked: Record<string, number> = {};
  const renderedOnly: Record<string, number> = {};
  for (const name of readdirSync(guideDir).sort()) {
    if (!name.endsWith('.md') || name.endsWith('-outline.md')) continue;
    if (!/-guide\.md$|quickstart\.md$/.test(name)) continue;
    const full = join(guideDir, name);
    const stats: GuideStats = { unwalked: 0, renderedOnly: 0 };
    const renderedForGuide = typeof rendered === 'function' ? rendered(name) : rendered;
    findings.push(
      ...checkGuide(full, readFileSync(full, 'utf8'), corpus, allow, renderedForGuide, stats)
    );
    unwalked[`docs/user-guides/${name}`] = stats.unwalked;
    renderedOnly[`docs/user-guides/${name}`] = stats.renderedOnly;
  }
  return { findings, unwalked, renderedOnly };
}

export function checkGuides(guideDir: string, sourceRoots: string[], allow: Allowlist): Finding[] {
  return runGuides(guideDir, sourceRoots, allow).findings;
}

/**
 * Where each guide stands against its baseline. `problems` fail the check (more source-only
 * quotes than the baseline); `notes` are only printed (fewer: lower the baseline).
 */
export function baselineReport(
  unwalked: Record<string, number>,
  baseline: Record<string, number> = {},
  kind: 'unwalked' | 'renderedOnly' = 'unwalked'
): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  const field = kind === 'unwalked' ? 'unwalkedBaseline' : 'renderedOnlyBaseline';
  for (const [file, count] of Object.entries(unwalked).sort()) {
    const allowed = baseline[file] ?? 0;
    if (count > allowed) {
      problems.push(
        kind === 'unwalked'
          ? `${file}: ${count} quotes are found only in the app's source, baseline ${allowed}. Walk the screen they are on (guides/renderedTextWalk.spec.ts and rendered-text.json), or fix the quote.`
          : `${file}: ${count} quotes are found only in rendered-text.json, not in the app's source, baseline ${allowed}. The record may be stale (a label the app dropped): re-run the walk, or fix the quote.`
      );
    } else if (count < allowed) {
      notes.push(
        `${file}: only ${count} quotes in this bucket, baseline ${allowed}. Lower ${field} to ${count} in scripts/qa/guide-ui-strings.allowlist.json.`
      );
    }
  }
  return { problems, notes };
}

export function repoSourceRoots(root: string): string[] {
  const roots = [join(root, 'apps/myk9show/src')];
  for (const pkg of readdirSync(join(root, 'packages'))) {
    const src = join(root, 'packages', pkg, 'src');
    try {
      if (statSync(src).isDirectory()) roots.push(src);
    } catch {
      // package without a src directory
    }
  }
  return roots;
}

function main(): void {
  const root = resolve(import.meta.dirname, '../..');
  const allow = JSON.parse(
    readFileSync(join(root, 'scripts/qa/guide-ui-strings.allowlist.json'), 'utf8')
  ) as Allowlist;
  const renderedJson = readFileSync(join(root, 'docs/user-guides/rendered-text.json'), 'utf8');
  // Each guide is confirmed only by the screens its own role walked; a guide with no role gets none.
  const rendered = (guideFile: string) => {
    const role = guideRole(guideFile);
    return role === undefined ? '' : renderedCorpus(renderedJson, role);
  };
  const { findings, unwalked, renderedOnly } = runGuides(
    join(root, 'docs/user-guides'),
    repoSourceRoots(root),
    allow,
    rendered
  );
  for (const f of findings) {
    console.error(`${relative(root, f.file)}:${f.line}  "${f.text}" matches no string in the app`);
  }
  const a = baselineReport(unwalked, allow.unwalkedBaseline);
  const b = baselineReport(renderedOnly, allow.renderedOnlyBaseline, 'renderedOnly');
  const problems = [...a.problems, ...b.problems];
  const notes = [...a.notes, ...b.notes];
  for (const p of problems) console.error(p);
  for (const n of notes) console.log(`note: ${n}`);
  if (findings.length > 0) {
    console.error(
      `\n${findings.length} guide quote(s) match nothing in the app. Fix the guide, or add a non-UI quote to ` +
        'scripts/qa/guide-ui-strings.allowlist.json (nonUi).'
    );
  }
  if (findings.length > 0 || problems.length > 0) process.exit(1);
  console.log(
    `guide-ui-strings: every quoted UI string exists in the app (${Object.values(unwalked).reduce((a, b) => a + b, 0)} found only in source, not on a walked screen)`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
