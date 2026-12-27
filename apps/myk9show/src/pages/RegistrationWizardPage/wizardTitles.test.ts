import { describe, expect, it } from 'vitest';
import { resolveWizardTitles } from './wizardTitles';

/**
 * Pins the wizard's titles against the vocabulary standard
 * (docs/reference/ui-vocabulary.md). The e2e specs that also assert these
 * headings only run against staging, so without this a rename reaches review
 * with every local check green.
 */
describe('resolveWizardTitles', () => {
  it('names the exhibitor front door, with no on-behalf sub-line', () => {
    expect(resolveWizardTitles({ isInsideSidebar: false })).toEqual({
      workflowLabel: 'Enter',
      sidebarTitle: 'Enter This Show',
      workflowSubtitle: undefined,
    });
  });

  it('names neither whose dog nor why: the secretary has one Add entry (MYK9-1242)', () => {
    const titles = resolveWizardTitles({ isInsideSidebar: true });

    expect(titles).toEqual({
      workflowLabel: 'Add entry',
      sidebarTitle: 'Add entry',
      workflowSubtitle: 'Find the dog or its owner, or add them, then choose classes and payment.',
    });
    // "Mail-in" was one reason among several (a phone call, a walk-up, fixing
    // an exhibitor's mistake) for the identical action. Naming it made the
    // rest look unsupported.
    expect(titles.sidebarTitle).not.toMatch(/mail-in/i);
    // MYK9-2020: the sub-line is for the secretary at the desk, not an
    // exhibitor ("including yourself").
    expect(titles.workflowSubtitle).not.toMatch(/yourself/i);
  });
});
