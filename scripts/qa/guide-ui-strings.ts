/**
 * MYK9-2415: fail when a user guide quotes UI text the app does not render.
 *
 * Guides write UI labels in bold (**Show Desk**) or quotes ("N pending"). Each such span is looked
 * up, case-insensitively, whitespace-normalized and at word boundaries, in the text the app
 * rendered on the screens a read-only walk opened (`docs/user-guides/rendered-text.json`, written by
 * `guides/renderedTextWalk.spec.ts`). A guide is confirmed only by the screens of its own role.
 *
 * A quote is one of three things, or a finding:
 *  - on a walked screen of the guide's role: confirmed;
 *  - non-UI (a dog name, a key, a label the guide invents): `nonUi` in the allowlist;
 *  - on a screen no read-only walk can open (a Stripe state, a refund dialog, a screen another role
 *    owns): named one by one in `unreachable`, per guide, each with its reason. The list is exact,
 *    so it cannot grow unseen, and the check fails when an entry is walked now or the guide no longer
 *    quotes it, so it only shrinks.
 * Anything else is a finding with `file:line`. The app's source code is not consulted.
 *
 * Limits: a quoted span over 200 characters is skipped, a straight-quote pair can mis-pair across a
 * long quote, and a punctuation-only label such as **?** is checked as written. The record is only
 * as fresh as the last walk: a label the app renames stays "confirmed" until someone re-runs the
 * walk (`GUIDE_TEXT_OUT=... playwright test guides/renderedTextWalk.spec.ts`) and commits the result.
 *
 * Usage: tsx scripts/qa/guide-ui-strings.ts   (exit 1 on any unmatched span)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Why no read-only walk reaches a quote. */
export type UnreachableReason = 'other-role' | 'unreachable' | 'not-yet-walked';

export interface UnreachableQuote {
  text: string;
  /** `other-role`: a screen another role owns. `unreachable`: a state or action a read-only walk cannot make. `not-yet-walked`: reachable read-only, not walked yet. */
  why: UnreachableReason;
}

export interface Allowlist {
  /** Quotes that are not UI (dog names, sample data, keys, labels the guide invents). */
  nonUi: string[];
  /** Per guide (repo-relative path), the quotes no read-only walk reaches, one entry each. */
  unreachable: Record<string, UnreachableQuote[]>;
}

export interface Finding {
  file: string;
  line: number;
  text: string;
}

const SPAN_PATTERNS = [/\*\*([^*]+)\*\*/g, /"([^"]{1,200})"/g, /“([^”]{1,200})”/g];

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

/** The role whose screens confirm a guide's quotes: a page another role walked proves nothing about it. */
export function guideRole(guideFile: string): string | string[] | undefined {
  // Written for everyone at the show, so any of their screens confirms a quote.
  if (/no-internet-guide\.md$/.test(guideFile)) return ['secretary', 'exhibitor', 'judge'];
  if (/secretary-guide\.md$/.test(guideFile)) return 'secretary';
  if (/exhibitor-guide\.md$/.test(guideFile)) return 'exhibitor';
  if (/club-admin-guide\.md$/.test(guideFile)) return 'club-admin';
  if (/judge-steward-quickstart\.md$/.test(guideFile)) return 'judge';
  return undefined;
}

/**
 * The normalized lines of the rendered-text record, one per line (empty when there is none).
 * With `role`, only that role's (or those roles') screens count.
 */
export function renderedCorpus(json: string, role?: string | string[]): string {
  const roles = role === undefined ? undefined : [role].flat();
  const record = JSON.parse(json) as { screens?: { role?: string; lines?: string[] }[] };
  const lines: string[] = [];
  for (const screen of record.screens ?? []) {
    if (roles !== undefined && !roles.includes(screen.role ?? '')) continue;
    for (const line of screen.lines ?? []) {
      const n = normalize(line);
      if (n) lines.push(n);
    }
  }
  return lines.join('\n');
}

export interface GuideResult {
  findings: Finding[];
  /** Listed as unreachable, but the guide's own role walked it now: remove the entry. */
  walkedNow: string[];
  /** Listed as unreachable, but the guide no longer quotes it: remove the entry. */
  notQuoted: string[];
}

export function checkGuide(
  file: string,
  markdown: string,
  rendered: string,
  nonUi: string[],
  unreachable: UnreachableQuote[] = []
): GuideResult {
  const skip = new Set(nonUi.map(normalize));
  const listed = new Map(unreachable.map(q => [normalize(q.text), q.text]));
  const seen = new Set<string>();
  const walkedNow = new Set<string>();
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
          seen.add(key);
          if (rendered !== '' && corpusHas(rendered, key)) {
            if (listed.has(key)) walkedNow.add(listed.get(key) ?? part);
            continue;
          }
          if (listed.has(key)) continue;
          findings.push({ file, line: lineAt(block, m.index ?? 0), text: part });
        }
      }
    }
  }
  const notQuoted = [...listed].filter(([key]) => !seen.has(key)).map(([, text]) => text);
  return { findings, walkedNow: [...walkedNow], notQuoted };
}

export interface GuideRun {
  findings: Finding[];
  /** Problems with the unreachable list itself, one line each. */
  listProblems: string[];
  /** How many distinct quotes each guide has on the unreachable list. */
  unreachable: Record<string, number>;
}

export function runGuides(
  guideDir: string,
  allow: Allowlist,
  rendered: string | ((guideFile: string) => string) = ''
): GuideRun {
  const findings: Finding[] = [];
  const listProblems: string[] = [];
  const unreachable: Record<string, number> = {};
  const guides = readdirSync(guideDir).sort();
  // A list kept for a guide that was deleted or renamed would be ignored without a word.
  for (const path of Object.keys(allow.unreachable)) {
    if (!guides.includes(path.replace(/^docs\/user-guides\//, ''))) {
      listProblems.push(`${path}: no such guide. Remove its unreachable list from the allowlist.`);
    }
  }
  for (const name of guides) {
    if (!name.endsWith('.md') || name.endsWith('-outline.md')) continue;
    if (!/-guide\.md$|quickstart\.md$/.test(name)) continue;
    const full = join(guideDir, name);
    const path = `docs/user-guides/${name}`;
    const renderedForGuide = typeof rendered === 'function' ? rendered(name) : rendered;
    const list = allow.unreachable[path] ?? [];
    const result = checkGuide(
      full,
      readFileSync(full, 'utf8'),
      renderedForGuide,
      allow.nonUi,
      list
    );
    findings.push(...result.findings);
    for (const text of result.walkedNow) {
      listProblems.push(
        `${path}: "${text}" is on a walked screen now. Remove it from unreachable in scripts/qa/guide-ui-strings.allowlist.json.`
      );
    }
    for (const text of result.notQuoted) {
      listProblems.push(
        `${path}: "${text}" is on the unreachable list but the guide no longer quotes it. Remove the entry.`
      );
    }
    unreachable[path] = list.length;
  }
  return { findings, listProblems, unreachable };
}

export function checkGuides(guideDir: string, allow: Allowlist, rendered = ''): Finding[] {
  return runGuides(guideDir, allow, rendered).findings;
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
  const { findings, listProblems, unreachable } = runGuides(
    join(root, 'docs/user-guides'),
    allow,
    rendered
  );
  for (const f of findings) {
    console.error(
      `${relative(root, f.file)}:${f.line}  "${f.text}" is on no screen the walk recorded for this guide's role`
    );
  }
  for (const p of listProblems) console.error(p);
  if (findings.length > 0) {
    console.error(
      `\n${findings.length} guide quote(s) are on no walked screen. Walk the screen (guides/renderedTextWalk.spec.ts, then rebuild rendered-text.json), fix the guide, ` +
        'add a non-UI quote to nonUi, or (only when no read-only walk can reach it) to unreachable in scripts/qa/guide-ui-strings.allowlist.json.'
    );
  }
  if (findings.length > 0 || listProblems.length > 0) process.exit(1);
  console.log(
    `guide-ui-strings: every quoted UI string is on a walked screen (${Object.values(unreachable).reduce((a, b) => a + b, 0)} named as unreachable)`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
