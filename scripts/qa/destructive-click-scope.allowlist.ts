export interface AllowlistEntry {
  file: string;
  line: number;
  reason: string;
}

const E2E = 'apps/myk9show/src/test/e2e';

/**
 * Reviewed unscoped destructive locators (MYK9-2659). An entry is keyed on file:line, so a
 * shifted line resurfaces the finding; remove an entry when its line is fixed or moves.
 */
export const ALLOWLIST: readonly AllowlistEntry[] = [
  {
    file: `${E2E}/basic/registrationSmoke.spec.ts`,
    line: 73,
    reason: 'registration wizard navigation button (back/next/cancel), nothing is destroyed',
  },
  {
    file: `${E2E}/basic/registrationSmoke.spec.ts`,
    line: 74,
    reason: 'registration wizard navigation button (back/next/cancel), nothing is destroyed',
  },
  {
    file: `${E2E}/entities/entriesUI.spec.ts`,
    line: 113,
    reason: 'visibility assertion only, then Escape; the menu item is never clicked',
  },
  {
    file: `${E2E}/slice5-premium-capability-states.spec.ts`,
    line: 143,
    reason:
      'name is anchored to the vaccine this test created (`^Delete ${VACCINE}`), not a bare verb',
  },
  {
    file: `${E2E}/slice5-regression-paths.spec.ts`,
    line: 68,
    reason: 'visibility assertion only, the Remove control is never clicked',
  },
  {
    file: `${E2E}/myEntriesPullLinkMuted.spec.ts`,
    line: 26,
    reason: 'reads the computed colour of a "Change"/"Check in" link, never clicked',
  },
  {
    file: `${E2E}/myEntriesPullLinkMuted.spec.ts`,
    line: 57,
    reason:
      'reads the computed style of the "Pull or withdraw" link, never clicked (read-only spec)',
  },
  {
    file: `${E2E}/show/phase4CrossRoleSeams.spec.ts`,
    line: 147,
    reason:
      'visibility assertion on a dog card whose status chip reads Withdrawn/Scratched, never clicked',
  },
];
