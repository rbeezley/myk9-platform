import { expect, type Page } from '@playwright/test';
import { openAllShowRows } from './myShowsRows';

/** One show's section in the My Shows list; the Today panel above the list is not part of it. */
const SHOW_SECTION = '[data-testid="entries-filter-section"] section[aria-labelledby^="show-"]';

/** Waits until My Shows has drawn at least one show of the signed-in exhibitor. */
export async function expectMyShowsListed(page: Page, timeout: number): Promise<void> {
  await expect(page.locator(SHOW_SECTION).first()).toBeVisible({ timeout });
}

/**
 * Every class My Shows lists, one `show | dog | class | when` line each, sorted. `when` is the
 * date, time and trial a full card or past result prints; a compact dog line has none.
 *
 * Opens Past shows and every closed show row first, because a closed row draws no classes. Reads
 * the three layouts a show can take: full dog cards, one line per dog, and past results.
 */
export async function readListedClasses(page: Page): Promise<string[]> {
  await openAllShowRows(page);
  return page.locator(SHOW_SECTION).evaluateAll(sections => {
    const text = (node: Element | null | undefined) => node?.textContent?.trim() ?? '';
    const layouts = [
      ['.myk9-entries-dog-card', '.myk9-entries-dog-card-name', '.myk9-entries-class-name'],
      ['[data-testid="my-show-dog-line"]', 'p > span', '[data-testid="my-show-dog-line-class"]'],
      ['[data-testid="past-results-dog"]', 'h4', '[data-testid="past-result-class"]'],
    ] as const;
    const whenOf = (cls: Element) =>
      cls.matches('.myk9-entries-class-name')
        ? text(cls.parentElement?.previousElementSibling)
        : cls.matches('[data-testid="past-result-class"]')
          ? text(cls.nextElementSibling)
          : '';
    return sections
      .flatMap(section => {
        const show = text(document.getElementById(section.getAttribute('aria-labelledby') ?? ''));
        return layouts.flatMap(([dogRow, dogName, className]) =>
          [...section.querySelectorAll(dogRow)].flatMap(row =>
            [...row.querySelectorAll(className)].map(
              cls => `${show} | ${text(row.querySelector(dogName))} | ${text(cls)} | ${whenOf(cls)}`
            )
          )
        );
      })
      .sort();
  });
}
