/**
 * Destructive-click scope check (MYK9-2659).
 *
 * A locator whose accessible name matches a destructive verb and that is picked
 * by position (`.first()`, `.last()`, `.nth(n)`) with no row or dialog scope
 * earlier in the same chain is a coin flip on whichever row happens to sit at
 * that index. On 2026-08-31 an unscoped `.last()` revoked the canonical CI
 * secretary on shared staging (docs/lessons/README.md, `last-on-destructive`
 * and `confirm-click-destructive`).
 *
 * Scope = an earlier segment of the chain that is `locator(<selector>)` with a
 * dialog/row/list-item selector, `getByRole('dialog'|'alertdialog'|'row'|
 * 'listitem')`, or `.filter({ hasText | has })`; or a chain base that is not the
 * page (a variable such as `row` or `dialog`). A base that is a same-file const
 * is followed to its initializer, so `const rows = page.getByRole(...)` does not
 * hide an unscoped chain.
 *
 * Run: `pnpm qa:destructive-click-scope`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { ALLOWLIST, type AllowlistEntry } from './destructive-click-scope.allowlist';

export const DESTRUCTIVE_VERBS = /revoke|delete|remove|scratch|cancel|refund|confirm|withdraw/i;

const INDEX_METHODS = new Set(['first', 'last', 'nth']);
const CLICK_METHODS = new Set(['click', 'dblclick', 'tap']);
const TEXT_LOCATORS = new Set([
  'getByLabel',
  'getByTitle',
  'getByPlaceholder',
  'getByTestId',
  'getByAltText',
]);
const SCOPE_ROLES = new Set(['dialog', 'alertdialog', 'row', 'listitem']);
const SCOPE_SELECTOR =
  /role\s*=\s*["']?(dialog|alertdialog|row|listitem)|\bdialog\b|\b(li|tr)\b|\brow\b|(row|item|card|dialog)["'\]]/i;
const PAGE_LIKE_BASE = /^(page|popup|newPage|\w+Page)$/;

/** Roots (relative to the repo root) and loose files the scan covers. */
export const SCAN_ROOTS = ['apps/myk9show/src/test/e2e', 'apps/myk9show/e2e'];
/** Directories searched non-recursively for committed browser-walk scripts. */
export const WALK_SCRIPT_DIRS = ['apps/myk9show', 'scripts', 'scripts/qa'];
const SCAN_EXT = /\.(ts|tsx|mjs|js|cjs)$/;
const WALK_MARKER = /playwright|\.getByRole\(|\.locator\(/;

export interface Finding {
  file: string;
  line: number;
  text: string;
}

interface Segment {
  method: string;
  args: readonly ts.Expression[];
}

interface Chain {
  segments: Segment[];
  /** True when the chain does not start from the page, so an earlier scope exists. */
  scopedBase: boolean;
}

function unwrap(node: ts.Expression): ts.Expression {
  let cur = node;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAwaitExpression(cur) ||
    ts.isNonNullExpression(cur) ||
    ts.isAsExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

function collectConsts(sf: ts.SourceFile): Map<string, ts.Expression> {
  const consts = new Map<string, ts.Expression>();
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      node.parent.flags & ts.NodeFlags.Const
    ) {
      // A name declared twice in one file (two functions) is ambiguous: drop it.
      consts.set(
        node.name.text,
        consts.has(node.name.text) ? ts.factory.createNull() : node.initializer
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return consts;
}

function flatten(node: ts.Expression, consts: Map<string, ts.Expression>, depth = 0): Chain {
  const expr = unwrap(node);
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
    const inner = flatten(expr.expression.expression, consts, depth);
    return {
      segments: [...inner.segments, { method: expr.expression.name.text, args: expr.arguments }],
      scopedBase: inner.scopedBase,
    };
  }
  if (ts.isPropertyAccessExpression(expr)) {
    // `this.page` is page-like; `foo.bar` (not a call) keeps the receiver's scope.
    if (expr.expression.kind === ts.SyntaxKind.ThisKeyword && PAGE_LIKE_BASE.test(expr.name.text)) {
      return { segments: [], scopedBase: false };
    }
    return flatten(expr.expression, consts, depth);
  }
  if (ts.isIdentifier(expr)) {
    const init = consts.get(expr.text);
    if (init && init.kind !== ts.SyntaxKind.NullKeyword && depth < 4) {
      return flatten(init, consts, depth + 1);
    }
    return { segments: [], scopedBase: !PAGE_LIKE_BASE.test(expr.text) };
  }
  return { segments: [], scopedBase: true };
}

function argText(arg: ts.Expression | undefined): string {
  return arg ? arg.getText() : '';
}

function roleName(args: readonly ts.Expression[]): string {
  const opts = args[1];
  if (!opts || !ts.isObjectLiteralExpression(opts)) return '';
  for (const p of opts.properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === 'name') {
      return p.initializer.getText();
    }
  }
  return '';
}

function isDestructive(seg: Segment, clicked: boolean): boolean {
  if (seg.method === 'getByRole') return DESTRUCTIVE_VERBS.test(roleName(seg.args));
  // getByText also matches status copy ("Refunded", "Withdrawn"); only a click makes it a control.
  if (seg.method === 'getByText') return clicked && DESTRUCTIVE_VERBS.test(argText(seg.args[0]));
  if (TEXT_LOCATORS.has(seg.method) || seg.method === 'locator') {
    return DESTRUCTIVE_VERBS.test(argText(seg.args[0]));
  }
  return false;
}

function isScope(seg: Segment): boolean {
  if (seg.method === 'getByRole') {
    const role = seg.args[0];
    return !!role && ts.isStringLiteralLike(role) && SCOPE_ROLES.has(role.text);
  }
  if (seg.method === 'locator') return SCOPE_SELECTOR.test(argText(seg.args[0]));
  if (seg.method === 'filter') {
    const opts = seg.args[0];
    return (
      !!opts &&
      ts.isObjectLiteralExpression(opts) &&
      opts.properties.some(
        p => p.name !== undefined && /^['"]?(hasText|has)['"]?$/.test(p.name.getText())
      )
    );
  }
  return false;
}

/** Findings for one source file. `path` is only used to label results. */
export function scanSource(path: string, source: string): Finding[] {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const consts = collectConsts(sf);
  const findings: Finding[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      INDEX_METHODS.has(node.expression.name.text)
    ) {
      const chain = flatten(node.expression.expression, consts);
      const outer = node.parent;
      const clicked = ts.isPropertyAccessExpression(outer) && CLICK_METHODS.has(outer.name.text);
      if (!chain.scopedBase) {
        let scoped = false;
        let flagged = false;
        for (const seg of chain.segments) {
          if (isScope(seg)) scoped = true;
          // A segment that is itself the destructive match counts only scope seen before it
          // or inside its own selector; handled by checking isScope first.
          if (isDestructive(seg, clicked) && !scoped) flagged = true;
        }
        if (flagged) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          findings.push({
            file: path,
            line: line + 1,
            text: node.getText(sf).replace(/\s+/g, ' '),
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (SCAN_EXT.test(name)) out.push(full);
  }
}

/** Every file the check covers, as repo-relative posix paths. */
export function listScanFiles(root: string): string[] {
  const files: string[] = [];
  for (const r of SCAN_ROOTS) walk(join(root, r), files);
  for (const d of WALK_SCRIPT_DIRS) {
    const dir = join(root, d);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (!SCAN_EXT.test(name) || !statSync(full).isFile()) continue;
      if (/\.test\.(ts|tsx)$/.test(name) || name === 'destructive-click-scope.ts') continue;
      if (WALK_MARKER.test(readFileSync(full, 'utf8'))) files.push(full);
    }
  }
  return [...new Set(files)].map(f => relative(root, f).split(sep).join('/')).sort();
}

export function scanTree(root: string): Finding[] {
  return listScanFiles(root).flatMap(rel => scanSource(rel, readFileSync(join(root, rel), 'utf8')));
}

export interface Verdict {
  failures: Finding[];
  staleAllowlist: AllowlistEntry[];
}

export function evaluate(findings: Finding[], allowlist: readonly AllowlistEntry[]): Verdict {
  const key = (f: { file: string; line: number }) => `${f.file}:${f.line}`;
  const allowed = new Set(allowlist.map(key));
  const seen = new Set(findings.map(key));
  return {
    failures: findings.filter(f => !allowed.has(key(f))),
    staleAllowlist: allowlist.filter(a => !seen.has(key(a))),
  };
}

export function renderVerdict(v: Verdict): string {
  const lines: string[] = [];
  for (const f of v.failures) {
    lines.push(
      `${f.file}:${f.line}: destructive locator picked by position with no row or dialog scope: ${f.text}`
    );
  }
  for (const a of v.staleAllowlist) {
    lines.push(
      `${a.file}:${a.line}: allowlist entry no longer matches a finding, remove it (${a.reason})`
    );
  }
  if (lines.length) {
    lines.push(
      'Scope the click to its row or dialog (locator("li", { hasText }) / locator(\'[role="dialog"]\')), never .first()/.last()/.nth(). See docs/lessons/README.md#last-on-destructive.'
    );
  }
  return lines.join('\n');
}

function main(): number {
  const root = process.cwd();
  const out = renderVerdict(evaluate(scanTree(root), ALLOWLIST));
  if (out) {
    console.error(out);
    return 1;
  }
  console.log('destructive-click-scope: ok');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main());
}
