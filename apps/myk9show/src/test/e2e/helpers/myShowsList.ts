import { expect, type Page } from '@playwright/test';

/** One show's section in the My Shows list; the Today panel above the list is not part of it. */
const SHOW_SECTION = '[data-testid="entries-filter-section"] section[aria-labelledby^="show-"]';

/** Waits until My Shows has drawn at least one show of the signed-in exhibitor. */
export async function expectMyShowsListed(page: Page, timeout: number): Promise<void> {
  await expect(page.locator(SHOW_SECTION).first()).toBeVisible({ timeout });
}

/**
 * Every class My Shows lists, one `show | dog | class` line each, sorted.
 *
 * Opens Past shows and every closed show row first, because a closed row draws no classes. Reads
 * the three layouts a show can take: full dog cards, one line per dog, and past results.
 */
export async function readListedClasses(page: Page): Promise<string[]> {
  const list = page.getByTestId('entries-filter-section');
  const closed = list.locator(
    'section[aria-labelledby="my-shows-past"] > * > button[aria-expanded="false"], ' +
      '[data-testid="my-show-row-trigger"][aria-expanded="false"]'
  );
  while ((await closed.count()) > 0) {
    await closed.first().click();
  }
  return page.locator(SHOW_SECTION).evaluateAll(sections => {
    const text = (node: Element | null) => node?.textContent?.trim() ?? '';
    const layouts = [
      ['.myk9-entries-dog-card', '.myk9-entries-dog-card-name', '.myk9-entries-class-name'],
      ['[data-testid="my-show-dog-line"]', 'p > span', '[data-testid="my-show-dog-line-class"]'],
      ['[data-testid="past-results-dog"]', 'h4', '[data-testid="past-result-class"]'],
    ] as const;
    return sections
      .flatMap(section => {
        const show = text(document.getElementById(section.getAttribute('aria-labelledby') ?? ''));
        return layouts.flatMap(([dogRow, dogName, className]) =>
          [...section.querySelectorAll(dogRow)].flatMap(row =>
            [...row.querySelectorAll(className)].map(
              cls => `${show} | ${text(row.querySelector(dogName))} | ${text(cls)}`
            )
          )
        );
      })
      .sort();
  });
}
