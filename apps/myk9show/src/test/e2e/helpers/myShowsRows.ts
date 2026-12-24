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

/**
 * Open Past shows and every closed show row, so whatever sits inside a row (a wait-list place,
 * MYK9-3433 step 5) can be read. Rows can arrive after the first paint (the wait-list read is its
 * own query), so a caller retries this together with its assertion.
 */
/** The Past shows toggle: its name is the count and the latest result (MYK9-3433 step 6). */
export function pastShowsToggle(page: Page) {
  return page
    .getByRole('region', { name: 'Past shows' })
    .getByRole('button', { name: /^\d+ shows?\b/ });
}

export async function openAllShowRows(page: Page): Promise<void> {
  const past = pastShowsToggle(page);
  if ((await past.count()) > 0 && (await past.first().getAttribute('aria-expanded')) !== 'true') {
    await past.first().click();
  }
  await openUpcomingShowRows(page);
}
