/**
 * Below the lg breakpoint the Reports page folds every phase but the current one to a single
 * line (MYK9-2973). Open them all before looking for a report by name; on a laptop nothing is
 * folded and this does nothing.
 */

import type { Page } from '@playwright/test';

export async function expandReportPhases(page: Page): Promise<void> {
  const folded = page.locator(
    '[data-testid="report-phase-sections"] button[aria-expanded="false"]'
  );
  while ((await folded.count()) > 0) {
    await folded.first().click();
  }
}
