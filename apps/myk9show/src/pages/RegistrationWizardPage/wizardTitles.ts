/**
 * The registration wizard's own titles, as a pure function of where it
 * is rendered.
 *
 * Extracted from `useRegistrationWizardState` so the vocabulary standard
 * (docs/reference/ui-vocabulary.md) has a local guard. Before this, the only
 * coverage of these strings was four Playwright heading assertions that need
 * staging, so a rename could pass every check a laptop can run.
 *
 * One name for every staff entry, whenever it arrives and with or without internet (MYK9-3666).
 */
export interface WizardTitleModes {
  /** Rendered inside the secretary sidebar, i.e. entering on someone's behalf. */
  isInsideSidebar: boolean;
}

export interface WizardTitles {
  /** Breadcrumb tail. */
  workflowLabel: string;
  /** Sidebar `<h1>`. */
  sidebarTitle: string;
  /** Sub-line under the `<h1>`; absent for an exhibitor entering their own dogs. */
  workflowSubtitle: string | undefined;
}

export function resolveWizardTitles({ isInsideSidebar }: WizardTitleModes): WizardTitles {
  return {
    workflowLabel: isInsideSidebar ? 'Add entry' : 'Enter',
    sidebarTitle: isInsideSidebar ? 'Add entry' : 'Enter This Show',
    workflowSubtitle: isInsideSidebar
      ? 'Find the dog or its owner, or add them, then choose classes and payment.'
      : undefined,
  };
}
