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
    file: `${E2E}/slice3b-entitlement-transition-evidence.spec.ts`,
    line: 214,
    reason:
      'real instance of last-on-destructive: should be dialog-scoped, but the dialog markup needs a live staging run to confirm, so it is left for the owner of that spec',
  },
  {
    file: `${E2E}/slice5-premium-capability-states.spec.ts`,
    line: 143,
    reason:
      'name is anchored to the vaccine this test created (`^Delete ${VACCINE}`), not a bare verb',
  },
  {
    file: `${E2E}/slice5-premium-capability-states.spec.ts`,
    line: 147,
    reason:
      'optional confirm step that tolerates its absence; should be dialog-scoped but needs a live run to confirm the dialog role',
  },
  {
    file: `${E2E}/slice5-regression-paths.spec.ts`,
    line: 68,
    reason: 'visibility assertion only, the Remove control is never clicked',
  },
];
