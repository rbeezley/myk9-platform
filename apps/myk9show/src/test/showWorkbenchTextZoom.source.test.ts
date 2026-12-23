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
    expect(src('index.css')).toMatch(/^@import '\.\/styles\/show-workbench\.css';$/m);
  });

  it('wraps no-wrap buttons and links, never tabs or select boxes, and never past their row', () => {
    // Pinned byte for byte below the header comment: every selector, exclusion and declaration
    // (scope, tab and select-box skips, min-w-* and min-h-* touch floors, INTENT.md section 3) is
    // a deliberate edit of this text, never a quiet one.
    const css = src('styles/show-workbench.css');
    // Nothing before the header comment, and the header is a comment.
    expect(css.startsWith('/*\n * MYK9-3342:')).toBe(true);
    expect(css.slice(css.indexOf('*/') + 2)).toBe(`
.show-workbench :is(a, button).whitespace-nowrap:not([role='tab'], [role='combobox']) {
  max-width: 100%;
  flex-wrap: wrap;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* A \`min-w-*\` utility (for example the 44px width of an icon button) keeps its own floor. */
.show-workbench
  :is(a, button).whitespace-nowrap:not([role='tab'], [role='combobox'], [class*='min-w-']) {
  min-width: fit-content;
}

.show-workbench
  :is(a, button).whitespace-nowrap:is(.h-8, .h-9, .h-10, .h-11):not(
    [role='tab'],
    [role='combobox']
  ) {
  height: auto;
}

.show-workbench
  :is(a, button).whitespace-nowrap.h-8:not([role='tab'], [role='combobox'], [class*='min-h-']) {
  min-height: 2rem;
}

.show-workbench
  :is(a, button).whitespace-nowrap.h-9:not([role='tab'], [role='combobox'], [class*='min-h-']) {
  min-height: 2.25rem;
}

.show-workbench
  :is(a, button).whitespace-nowrap.h-10:not([role='tab'], [role='combobox'], [class*='min-h-']) {
  min-height: 2.5rem;
}

.show-workbench
  :is(a, button).whitespace-nowrap.h-11:not([role='tab'], [role='combobox'], [class*='min-h-']) {
  min-height: 2.75rem;
}
`);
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
