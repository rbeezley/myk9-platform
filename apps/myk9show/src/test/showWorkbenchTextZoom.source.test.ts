import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3342: with enlarged phone text a one-line button label passed the screen edge and the
 * whole show workbench scrolled sideways. One rule (styles/show-workbench.css) lets a no-wrap
 * button or link inside the workbench wrap instead, and grow taller rather than overflow its
 * fixed height. These guard that the rule is still loaded, still scoped, and still applied.
 */
const src = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

/** Each rule as one-line selector and body, so line breaks from the formatter do not matter. */
function cssRules(css: string): { selector: string; body: string }[] {
  const flat = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/,? \)/g, ')');
  return [...flat.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    body: body.trim(),
  }));
}

describe('show workbench text zoom (MYK9-3342)', () => {
  it('loads the wrap rule globally', () => {
    expect(src('index.css')).toContain("@import './styles/show-workbench.css';");
  });

  it('wraps no-wrap buttons and links, never tabs or select boxes, and never past their row', () => {
    const rules = cssRules(src('styles/show-workbench.css'));
    const SKIP = ":not([role='tab'], [role='combobox']";
    // Every rule stays inside the workbench and leaves tabs and select boxes alone.
    for (const { selector } of rules) {
      // One selector per rule: a second, unscoped selector in a list would reach the whole app.
      expect(selector.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, '()')).not.toContain(',');
      expect(selector.startsWith('.show-workbench :is(a, button).whitespace-nowrap')).toBe(true);
      expect(selector).toContain(SKIP);
    }
    const find = (declaration: string) => rules.find(rule => rule.body.includes(declaration));
    expect(find('white-space: normal;')?.body).toContain('max-width: 100%;');
    expect(find('white-space: normal;')?.body).toContain('overflow-wrap: break-word;');
    // At standard text a label stays on one line beside its neighbours; a min-w-* floor wins.
    expect(find('min-width: fit-content;')?.selector).toContain("[class*='min-w-']");
    // A fixed-height button grows for a second line, but its own size floor never overrides a
    // min-h-* utility: that is the 44px touch floor (INTENT.md section 3).
    expect(rules.find(rule => /(^|[\s;])height: auto;/.test(rule.body))?.selector).toContain(
      ':is(.h-8, .h-9, .h-10, .h-11)'
    );
    for (const [size, rem] of [
      ['h-8', '2rem'],
      ['h-9', '2.25rem'],
      ['h-10', '2.5rem'],
      ['h-11', '2.75rem'],
    ]) {
      const floor = rules.find(rule => rule.selector.includes(`.whitespace-nowrap.${size}:not(`));
      expect(floor?.selector).toContain("[class*='min-h-']");
      expect(floor?.body).toBe(`min-height: ${rem};`);
    }
  });

  it('scopes it to the workbench tabs and their pages', () => {
    expect(src('components/shows/ShowDetails/ShowManagementShell.tsx')).toMatch(
      /className="show-workbench /
    );
  });

  it('keeps the Entry Forms search no wider than its row', () => {
    expect(src('components/entries/management/EntryManagementViewToolbar.tsx')).toContain(
      'min-w-[min(15rem,100%)]'
    );
  });
});
