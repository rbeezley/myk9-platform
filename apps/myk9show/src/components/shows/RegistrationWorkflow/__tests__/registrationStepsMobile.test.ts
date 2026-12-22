/**
 * Mobile/dark-mode guard for the exhibitor registration step components
 * (impeccable #7 PR B). Source-text regression tests, matching the repo's
 * fs.readFileSync convention — they pin the dark: variants, semantic tokens, and
 * mobile touch-target rules so a refactor can't silently drop them. Exhibitors
 * enter shows from phones, so these are correctness invariants, not nits.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.join(__dirname, '..');
const read = (rel: string) => readFileSync(path.join(dir, rel), 'utf8');

const dogStep = read('DogSelectionStep.tsx');
const classComponents = read('ClassSelectionStep.components.tsx');
const dogSwitcher = read('ClassSelectionStep.dogSwitcher.tsx');
const confirmation = read('ConfirmationStep.tsx');
const summary = read('EntriesPanel/EntriesPanel.totals.tsx');
const css = readFileSync(
  path.join(__dirname, '../../../../styles/myk9-registration-workflow.css'),
  'utf8'
);

describe('registration steps — dark-mode theming guards', () => {
  it('DogSelectionStep uses semantic tokens, not raw gray, and dark-aware status colors', () => {
    expect(dogStep).not.toContain('text-gray-');
    expect(dogStep).toContain('text-muted-foreground');
    expect(dogStep).toContain('text-destructive'); // eligibility issues
    expect(dogStep).toContain('text-warning'); // warnings
  });

  it('ClassSelectionStep status colors use dark-aware semantic tokens, not bg-muted', () => {
    // The "already entered" state uses the theme-aware --success token (light
    // green-800 / dark green-400) instead of a hardcoded teal palette class, so
    // it adapts to the in-app dark toggle without a dark: variant.
    expect(classComponents).toContain('text-success');
    expect(classComponents).not.toContain('text-teal-');
    expect(classComponents).not.toContain('bg-gray-50');
  });

  it('the entries panel totals drop raw gray and dark-adapt the discount color', () => {
    expect(summary).not.toContain('text-gray-600');
    expect(summary).toContain('text-success');
  });

  it('ConfirmationStep status list/badge colors carry dark variants', () => {
    expect(confirmation).toContain('text-success');
    expect(confirmation).toContain('text-warning');
    expect(confirmation).toContain('text-destructive'); // missing-info
  });
});

describe('registration steps — mobile responsive guards', () => {
  it('the dog list uses page flow on phones and an inner scroller only at md', () => {
    expect(dogStep).toContain('h-auto');
    expect(dogStep).toContain('md:h-[400px]');
    expect(dogStep).not.toContain('h-[55vh]');
  });

  it('the dog buttons wrap instead of overflowing', () => {
    const list = dogSwitcher.slice(dogSwitcher.indexOf('<TabsList'));
    expect(list.slice(0, list.indexOf('>'))).toContain('flex-wrap');
  });

  it('class rows keep a tap height of at least 44px at every width', () => {
    const row = css.slice(css.indexOf('.myk9-level-chip {'));
    expect(row.slice(0, row.indexOf('}'))).toContain('min-height: 56px');
  });
});
