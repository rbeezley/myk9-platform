import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

import { ALLOWLIST } from './destructive-click-scope.allowlist';
import {
  evaluate,
  listScanFiles,
  renderVerdict,
  scanSource,
  scanTree,
} from './destructive-click-scope';

const roots: string[] = [];
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

function makeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'destructive click scope '));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const flagged = (code: string) => scanSource('x.spec.ts', code).length;

describe('flagged (unscoped destructive locator picked by position)', () => {
  it.each([
    ["page.getByRole('button', { name: /revoke/i }).last()"],
    ["page.getByRole('button', { name: /delete/i }).first()"],
    ["page.getByRole('button', { name: /remove entry/i }).nth(2)"],
    ["page.getByRole('button', { name: 'Scratch' }).first()"],
    ["page.getByRole('button', { name: new RegExp('cancel|refund') }).last()"],
    ['page.getByLabel(/withdraw/i).first()'],
    ['page.locator(\'button:has-text("Delete")\').first()'],
    ["this.page.getByRole('button', { name: /confirm/i }).last()"],
  ])('%s', expr => {
    expect(flagged(`await ${expr}.click();`)).toBe(1);
  });

  it.each([
    ["page.getByRole('button').filter({ hasText: /Delete/ }).first()"],
    ["page.getByRole('button').filter({ hasText: 'Remove' }).last()"],
    ["page.locator('button', { hasText: /delete/i }).first()"],
    ["page.locator('div').locator('button', { hasText: 'Remove' }).first()"],
    ["page.locator('.card').getByRole('button', { name: /delete/i }).first()"],
    ["page.locator('.foo-item').getByRole('button', { name: /delete/i }).first()"],
    ["page.locator('div.list-item-x').getByRole('button', { name: /delete/i }).first()"],
  ])('%s', expr => {
    expect(flagged(`await ${expr}.click();`)).toBe(1);
  });

  it('resolves a name held in a same-file const', () => {
    const code = `const N = /revoke/i;\nawait page.getByRole('button', { name: N }).last().click();`;
    expect(flagged(code)).toBe(1);
  });

  it('follows a let assigned once, but a reassigned let stays scoped', () => {
    const once = `let btns = page.getByRole('button', { name: /revoke/i });\nawait btns.last().click();`;
    expect(flagged(once)).toBe(1);
    const twice = `let btns = page.getByRole('button', { name: /revoke/i });\nbtns = row;\nawait btns.last().click();`;
    expect(flagged(twice)).toBe(0);
  });

  it('treats a parameter annotated Page as the page', () => {
    const code = `async function f(p: Page) { await p.getByRole('button', { name: /revoke/i }).last().click(); }`;
    expect(flagged(code)).toBe(1);
  });

  it('follows a same-file const to the page-level chain', () => {
    const code = `const btns = page.getByRole('button', { name: /revoke/i });\nawait btns.last().click();`;
    expect(flagged(code)).toBe(1);
  });

  it('a filter after the destructive segment is not a scope', () => {
    expect(
      flagged(`page.getByRole('button', { name: /delete/i }).filter({ hasText: 'x' }).first()`)
    ).toBe(1);
  });

  it('getByText counts only when clicked', () => {
    expect(flagged(`await page.getByText(/delete/i).first().click();`)).toBe(1);
  });

  it('reports the line number', () => {
    const f = scanSource(
      'a.spec.ts',
      `\n\nawait page.getByRole('button', { name: /revoke/i }).last().click();`
    );
    expect(f).toMatchObject([{ file: 'a.spec.ts', line: 3 }]);
  });
});

describe('not flagged', () => {
  it.each([
    [`page.locator('[role="dialog"]').getByRole('button', { name: /confirm/i })`],
    [`page.locator('[role="dialog"]').getByRole('button', { name: /confirm/i }).last()`],
    [`page.locator('li', { hasText: email }).getByRole('button', { name: /revoke/i })`],
    [`page.locator('li', { hasText: email }).getByRole('button', { name: /revoke/i }).first()`],
    [`page.getByRole('dialog').getByRole('button', { name: /delete/i }).last()`],
    [
      `page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: /remove/i }).first()`,
    ],
    [`page.getByRole('listitem').getByRole('button', { name: /cancel/i }).nth(1)`],
    [`row.getByRole('button', { name: /revoke/i }).last()`],
    [`dialog.getByRole('button', { name: /confirm/i }).first()`],
    [
      `page.locator('li').filter({ hasText: email }).getByRole('button', { name: /revoke/i }).first()`,
    ],
    [`page.locator('tr.foo').getByRole('button', { name: /delete/i }).first()`],
    [`page.locator('[data-testid*=row]').getByRole('button', { name: /delete/i }).first()`],
    [`page.locator('[role=alertdialog]').getByRole('button', { name: /confirm/i }).first()`],
    [`page.getByRole('button', { name: /save/i }).first()`],
    [`page.getByRole('button', { name: /revoke/i })`],
  ])('%s', expr => {
    expect(flagged(`await ${expr}.click();`)).toBe(0);
  });

  it('getByText status copy without a click is not a control', () => {
    expect(flagged(`await expect(page.getByText(/refunded/i).first()).toBeVisible();`)).toBe(0);
  });

  it('a const bound to a scoped chain stays scoped', () => {
    const code = `const rows = page.locator('li', { hasText: e });\nawait rows.getByRole('button', { name: /revoke/i }).last().click();`;
    expect(flagged(code)).toBe(0);
  });
});

describe('tree scan', () => {
  const bad = `await page.getByRole('button', { name: /revoke/i }).last().click();\n`;
  const good = `await page.locator('li', { hasText: e }).getByRole('button', { name: /revoke/i }).click();\n`;

  it('names file and line, including a path with a space', () => {
    const root = makeRoot({
      'apps/myk9show/src/test/e2e/with space/my spec.spec.ts': `// x\n${bad}`,
      'apps/myk9show/src/test/e2e/clean spec.spec.ts': good,
    });
    const findings = scanTree(root);
    expect(findings).toMatchObject([
      { file: 'apps/myk9show/src/test/e2e/with space/my spec.spec.ts', line: 2 },
    ]);
    const out = renderVerdict(evaluate(findings, []));
    expect(out).toContain('apps/myk9show/src/test/e2e/with space/my spec.spec.ts:2:');
  });

  it('passes a tree with only scoped clicks', () => {
    const root = makeRoot({ 'apps/myk9show/src/test/e2e/a b.spec.ts': good });
    expect(evaluate(scanTree(root), []).failures).toEqual([]);
  });

  it('scans a committed walk script outside the e2e trees, but not scripts that never touch playwright or tests', () => {
    const root = makeRoot({
      'apps/myk9show/secretary walk.mjs': bad,
      'scripts/qa/plain.ts': `export const x = 1;`,
      'scripts/qa/fixture.test.ts': bad,
    });
    expect(listScanFiles(root)).toEqual(['apps/myk9show/secretary walk.mjs']);
    expect(scanTree(root)).toHaveLength(1);
  });

  it('an allowlisted finding passes and a stale allowlist entry fails', () => {
    const file = 'apps/myk9show/src/test/e2e/a b.spec.ts';
    const root = makeRoot({ [file]: bad });
    const findings = scanTree(root);
    expect(evaluate(findings, [{ file, line: 1, reason: 'r' }])).toEqual({
      failures: [],
      staleAllowlist: [],
    });
    const stale = evaluate(findings, [{ file, line: 9, reason: 'r' }]);
    expect(stale.failures).toHaveLength(1);
    expect(stale.staleAllowlist).toHaveLength(1);
  });
});

describe('real repository', () => {
  it('has no unscoped destructive locator outside the reviewed allowlist', () => {
    const verdict = evaluate(scanTree(process.cwd()), ALLOWLIST);
    expect(renderVerdict(verdict)).toBe('');
  });
});

describe('pages from newPage() and .or() alternatives', () => {
  const walk = (body: string) =>
    `const context = await browser.newContext();\nconst p2 = await context.newPage();\n${body}`;

  it('flags an unscoped destructive locator on a newPage() page', () => {
    expect(flagged(walk(`await p2.getByRole('button', { name: /revoke/i }).last().click();`))).toBe(
      1
    );
  });

  it('does not flag a scoped locator on a newPage() page', () => {
    expect(
      flagged(
        walk(
          `await p2.getByRole('dialog').getByRole('button', { name: /revoke/i }).last().click();`
        )
      )
    ).toBe(0);
  });

  it('still treats a non-page context chain as scoped', () => {
    expect(
      flagged(`const c = ctx;\nawait c.getByRole('button', { name: /revoke/i }).last().click();`)
    ).toBe(0);
  });

  it('flags a page-wide destructive alternative inside .or()', () => {
    expect(
      flagged(`await next.or(page.getByRole('button', { name: 'Delete' })).first().click();`)
    ).toBe(1);
  });

  it('does not flag .or() alternatives that are each scoped or harmless', () => {
    expect(
      flagged(
        `await next.or(page.getByRole('dialog').getByRole('button', { name: 'Delete' })).first().click();`
      )
    ).toBe(0);
    expect(
      flagged(`await next.or(page.getByRole('button', { name: 'Save' })).first().click();`)
    ).toBe(0);
  });

  it('treats a union as page-wide for later selectors unless every branch is scoped', () => {
    const dialog = "const dialog = page.getByRole('dialog');\n";
    expect(
      flagged(
        `${dialog}await dialog.or(page.locator('main')).getByRole('button', { name: 'Delete' }).first().click();`
      )
    ).toBe(1);
    expect(
      flagged(
        `${dialog}await dialog.or(page.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }).first().click();`
      )
    ).toBe(0);
  });

  it('carries a nested union’s final scope, through a const', () => {
    const fallback = "const fallback = page.getByRole('dialog').or(page.locator('main'));\n";
    expect(
      flagged(
        `${fallback}await row.or(fallback).getByRole('button', { name: 'Delete' }).first().click();`
      )
    ).toBe(1);
    const safe = "const safe = page.getByRole('dialog').or(page.getByRole('alertdialog'));\n";
    expect(
      flagged(`${safe}await row.or(safe).getByRole('button', { name: 'Delete' }).first().click();`)
    ).toBe(0);
  });

  it('judges a nested union inside a scoped receiver', () => {
    expect(
      flagged(
        `await next.or(other.or(page.getByRole('button', { name: 'Delete' }))).first().click();`
      )
    ).toBe(1);
  });
});
