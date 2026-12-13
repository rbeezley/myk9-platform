/**
 * Below the lg breakpoint the Reports page folds every phase but the current one to a single
 * line (MYK9-2973). Open them all before looking for a report by name; on a laptop nothing is
 * folded and this does nothing.
 */

import type { Page } from '@playwright/test';

export async function expandReportPhases(page: Page): Promise<void> {
  // `count()` does not wait, so wait for the catalog to mount before counting folded headers.
  await page.getByTestId('report-phase-sections').waitFor({ state: 'visible' });
  const folded = page.locator(
    '[data-testid="report-phase-sections"] button[aria-expanded="false"]'
  );
  while ((await folded.count()) > 0) {
    await folded.first().click();
  }
}
