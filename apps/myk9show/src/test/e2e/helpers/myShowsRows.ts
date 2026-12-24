import type { Page } from '@playwright/test';

/**
 * Open every closed upcoming show row on My Shows (MYK9-3433 Version D). With several upcoming
 * shows each is a row that opens in place, so a spec that reads class rows, dog cards or a show's
 * Actions menu opens them first. Bounded, so a row that will not open fails the read that follows
 * rather than spinning here.
 */
export async function openUpcomingShowRows(page: Page): Promise<void> {
  const closed = page.locator('[data-testid="my-show-row-trigger"][aria-expanded="false"]');
  for (let opened = 0; opened < 50 && (await closed.count()) > 0; opened++) {
    await closed.first().click();
  }
}
