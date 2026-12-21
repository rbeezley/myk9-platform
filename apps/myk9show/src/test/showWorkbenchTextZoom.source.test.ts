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

describe('show workbench text zoom (MYK9-3342)', () => {
  it('loads the wrap rule globally', () => {
    expect(src('index.css')).toContain("@import './styles/show-workbench.css';");
  });

  it('wraps no-wrap buttons and links, never tabs, and never past their row', () => {
    const css = src('styles/show-workbench.css');
    expect(css).toMatch(
      /\.show-workbench :is\(a, button\)\.whitespace-nowrap:not\(\[role='tab'\]\) \{[^}]*max-width: 100%;[^}]*white-space: normal;/
    );
    // At standard text a label stays on one line beside its neighbours.
    expect(css).toMatch(
      /:not\(\[role='tab'\], \[class\*='min-w-'\]\) \{\s*min-width: fit-content;/
    );
    expect(css).toMatch(/white-space: normal;\s*overflow-wrap: break-word;/);
    // A fixed-height button grows for a second line, but its own size floor never overrides a
    // min-h-* utility: that is the 44px touch floor (INTENT.md section 3).
    expect(css).toMatch(
      /:is\(\.h-8, \.h-9, \.h-10, \.h-11\):not\(\[role='tab'\]\) \{[^}]*height: auto;/
    );
    for (const size of ['h-8', 'h-9', 'h-10', 'h-11']) {
      expect(css).toContain(`.whitespace-nowrap.${size}:not([role='tab'], [class*='min-h-'])`);
    }
    for (const [size, rem] of [
      ['h-8', '2rem'],
      ['h-9', '2.25rem'],
      ['h-10', '2.5rem'],
      ['h-11', '2.75rem'],
    ]) {
      expect(css).toMatch(
        new RegExp(
          `\\.${size}:not\\(\\[role='tab'\\], \\[class\\*='min-h-'\\]\\) \\{\\s*min-height: ${rem.replace('.', '\\.')};`
        )
      );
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
