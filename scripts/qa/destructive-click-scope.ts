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
 * 'listitem')`, or `.filter({ hasText | has })` whose text is not itself a destructive verb; or a chain base that is not the
 * page (a variable such as `row` or `dialog`). A base that is a same-file const
 * is followed to its initializer, so `const rows = page.getByRole(...)` does not
 * hide an unscoped chain.
 *
 * This is a heuristic lint for the two incident shapes, not a proof. Known misses (accepted,
 * MYK9-2659 owner decision 2026-12-01; each is a false negative, never a false alarm):
 *  - A bare `row`/`listitem`/`tr`/`li` counts as scope though it matches every row, not the target.
 *  - Aliases resolve by name across the whole file, not lexical scope (a repeated `const btn` hides both).
 *  - An options object held in a const or spread (`{ ...opts }`) loses its `name`.
 *  - `const c = page.getByText('Confirm').first(); await c.click()` is not seen as a click.
 *  - The allowlist is keyed on file:line, so a changed target on an exempt line stays exempt.
 *  - Pages reached any way but a same-file `newPage()` const or a `page`-like name are unscoped-blind.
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
/** `[role=dialog]`, `[data-testid*=row]`-style attributes. Tested on the raw selector. */
const SCOPE_ATTRIBUTE =
  /\[\s*role\s*[~|^$*]?=\s*["']?(dialog|alertdialog|row|listitem)\b|\[\s*data-testid\s*[~|^$*]?=\s*["']?[\w-]*(row|dialog|list-?item)/i;
/** A bare `li`, `tr` or `dialog` element, tested after quoted text and `:has-text()` are removed. */
const SCOPE_ELEMENT = /(?<![\w.#:\-[])(li|tr|dialog)(?![\w-])/i;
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

type Consts = Map<string, ts.Expression>;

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

/** Names reassigned after declaration: a `let` that is assigned again is ambiguous. */
function collectReassigned(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  const visit = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      ts.isIdentifier(node.left)
    ) {
      out.add(node.left.text);
    }
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      ts.isIdentifier(node.operand)
    ) {
      out.add(node.operand.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

interface Bindings {
  consts: Consts;
  /** Parameters annotated `: Page`, which are the page even under another name. */
  pageParams: Set<string>;
}

function collectBindings(sf: ts.SourceFile): Bindings {
  const consts: Consts = new Map();
  const pageParams = new Set<string>();
  const reassigned = collectReassigned(sf);
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const isConst = (node.parent.flags & ts.NodeFlags.Const) !== 0;
      const isLet = (node.parent.flags & ts.NodeFlags.Let) !== 0;
      const name = node.name.text;
      if (isConst || (isLet && !reassigned.has(name))) {
        // A name declared twice in one file (two functions) is ambiguous: drop it.
        consts.set(name, consts.has(name) ? ts.factory.createNull() : node.initializer);
      } else if (isLet) {
        consts.set(name, ts.factory.createNull());
      }
    }
    if (
      ts.isParameter(node) &&
      ts.isIdentifier(node.name) &&
      node.type &&
      ts.isTypeReferenceNode(node.type) &&
      node.type.typeName.getText() === 'Page'
    ) {
      pageParams.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { consts, pageParams };
}

function isNewPageCall(node: ts.Expression): boolean {
  const expr = unwrap(node);
  return (
    ts.isCallExpression(expr) &&
    ts.isPropertyAccessExpression(expr.expression) &&
    expr.expression.name.text === 'newPage'
  );
}

function flatten(node: ts.Expression, bind: Bindings, depth = 0): Chain {
  const { consts, pageParams } = bind;
  const expr = unwrap(node);
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
    const inner = flatten(expr.expression.expression, bind, depth);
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
    return flatten(expr.expression, bind, depth);
  }
  if (ts.isIdentifier(expr)) {
    const init = consts.get(expr.text);
    if (init && init.kind !== ts.SyntaxKind.NullKeyword && depth < 4) {
      // `const p2 = await context.newPage()` is a page, not a scope to inherit from `context`.
      if (isNewPageCall(init)) return { segments: [], scopedBase: false };
      return flatten(init, bind, depth + 1);
    }
    const pageLike = pageParams.has(expr.text) || PAGE_LIKE_BASE.test(expr.text);
    return { segments: [], scopedBase: !pageLike };
  }
  return { segments: [], scopedBase: true };
}

/** Source text of an expression, following a same-file const identifier to its initializer. */
function textOf(arg: ts.Expression | undefined, consts: Consts, depth = 0): string {
  if (!arg) return '';
  const expr = unwrap(arg);
  if (ts.isIdentifier(expr) && depth < 4) {
    const init = consts.get(expr.text);
    if (init && init.kind !== ts.SyntaxKind.NullKeyword) return textOf(init, consts, depth + 1);
  }
  return ts.isStringLiteralLike(expr) ? expr.text : expr.getText();
}

/** The text of one property of an options object argument (`name`, `hasText`, `has`). */
function optionText(arg: ts.Expression | undefined, keys: RegExp, consts: Consts): string {
  if (!arg) return '';
  const opts = unwrap(arg);
  if (!ts.isObjectLiteralExpression(opts)) return '';
  for (const p of opts.properties) {
    if (p.name !== undefined && keys.test(p.name.getText().replace(/['"]/g, ''))) {
      if (ts.isPropertyAssignment(p)) return textOf(p.initializer, consts);
      if (ts.isShorthandPropertyAssignment(p)) return textOf(p.name, consts);
    }
  }
  return '';
}

function isDestructive(seg: Segment, clicked: boolean, consts: Consts): boolean {
  const first = textOf(seg.args[0], consts);
  if (seg.method === 'getByRole') {
    return DESTRUCTIVE_VERBS.test(optionText(seg.args[1], /^name$/, consts));
  }
  // getByText also matches status copy ("Refunded", "Withdrawn"); only a click makes it a control.
  if (seg.method === 'getByText') return clicked && DESTRUCTIVE_VERBS.test(first);
  if (TEXT_LOCATORS.has(seg.method)) return DESTRUCTIVE_VERBS.test(first);
  if (seg.method === 'locator') {
    return (
      DESTRUCTIVE_VERBS.test(first) ||
      DESTRUCTIVE_VERBS.test(optionText(seg.args[1], /^hasText$/, consts))
    );
  }
  // A filter whose own text is the verb narrows to the destructive control, it is not a row scope.
  if (seg.method === 'filter') {
    return DESTRUCTIVE_VERBS.test(optionText(seg.args[0], /^hasText$/, consts));
  }
  return false;
}

function isScopeSelector(selector: string): boolean {
  if (SCOPE_ATTRIBUTE.test(selector)) return true;
  const bare = selector
    .replace(/:has-text\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, '')
    .replace(/"[^"]*"|'[^']*'/g, '');
  return SCOPE_ELEMENT.test(bare);
}

function isScope(seg: Segment, consts: Consts): boolean {
  if (seg.method === 'getByRole') {
    const role = seg.args[0];
    return !!role && ts.isStringLiteralLike(role) && SCOPE_ROLES.has(role.text);
  }
  if (seg.method === 'locator') return isScopeSelector(textOf(seg.args[0], consts));
  if (seg.method === 'filter') {
    if (isDestructive(seg, false, consts)) return false;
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

/**
 * Walks a chain left to right. `flagged`: it reaches a destructive match before any scope.
 * `scoped`: the scope at its END, which is what a later selector inherits. Each `.or(x)`
 * alternative is walked the same way from its own base, so nested unions (inline or through
 * a const) are judged by their own final scope, and a union stays scoped only when every
 * branch ends scoped: `dialog.or(page.locator('main')).getByRole('button', { name: 'Delete' })`
 * is page-wide.
 */
function walkChain(
  chain: Chain,
  clicked: boolean,
  bind: Bindings
): { flagged: boolean; scoped: boolean } {
  const { consts } = bind;
  let scoped = chain.scopedBase;
  for (const seg of chain.segments) {
    if (seg.method === 'or' && seg.args[0]) {
      const alt = walkChain(flatten(seg.args[0], bind), clicked, bind);
      if (alt.flagged) return { flagged: true, scoped };
      scoped = scoped && alt.scoped;
      continue;
    }
    if (isScope(seg, consts)) scoped = true;
    // A segment that is itself the destructive match counts only scope seen before it
    // or inside its own selector; handled by checking isScope first.
    if (isDestructive(seg, clicked, consts) && !scoped) return { flagged: true, scoped };
  }
  return { flagged: false, scoped };
}

const chainFlagged = (chain: Chain, clicked: boolean, bind: Bindings): boolean =>
  walkChain(chain, clicked, bind).flagged;

/** Findings for one source file. `path` is only used to label results. */
export function scanSource(path: string, source: string): Finding[] {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const bind = collectBindings(sf);
  const findings: Finding[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      INDEX_METHODS.has(node.expression.name.text)
    ) {
      const chain = flatten(node.expression.expression, bind);
      const outer = node.parent;
      const clicked = ts.isPropertyAccessExpression(outer) && CLICK_METHODS.has(outer.name.text);
      if (chainFlagged(chain, clicked, bind)) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        findings.push({ file: path, line: line + 1, text: node.getText(sf).replace(/\s+/g, ' ') });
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
