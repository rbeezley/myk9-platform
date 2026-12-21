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
    // Pinned whole: any change to a selector or declaration is a deliberate edit of this list.
    const scope = '.show-workbench :is(a, button).whitespace-nowrap';
    const skip = "[role='tab'], [role='combobox']";
    expect(cssRules(src('styles/show-workbench.css'))).toEqual([
      // Wrap instead of passing the row edge.
      {
        selector: `${scope}:not(${skip})`,
        body: 'max-width: 100%; white-space: normal; overflow-wrap: break-word;',
      },
      // At standard text a label stays on one line beside its neighbours; a min-w-* floor wins.
      {
        selector: `${scope}:not(${skip}, [class*='min-w-'])`,
        body: 'min-width: fit-content;',
      },
      // A fixed-height button grows for a second line, keeping its own height as a floor unless a
      // min-h-* utility (the 44px touch floor, INTENT.md section 3) sets it.
      {
        selector: `${scope}:is(.h-8, .h-9, .h-10, .h-11):not(${skip})`,
        body: 'height: auto;',
      },
      ...[
        ['h-8', '2rem'],
        ['h-9', '2.25rem'],
        ['h-10', '2.5rem'],
        ['h-11', '2.75rem'],
      ].map(([size, rem]) => ({
        selector: `${scope}.${size}:not(${skip}, [class*='min-h-'])`,
        body: `min-height: ${rem};`,
      })),
    ]);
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
