import { expect, type Page } from '@playwright/test';

/**
 * The Dogs / My Dogs title. Beside an open dog (wide) it is the list column's own heading text and
 * the page's h1 is the open dog's; with no dog beside the list (a phone) it is the page's h1.
 */
export async function expectDogsTitle(
  page: Page,
  title: 'Dogs' | 'My Dogs',
  options: { timeout?: number } = {}
) {
  const h1 = page.getByRole('heading', { name: title, level: 1 });
  const listTitle = page
    .getByRole('region', { name: 'Dog list' })
    .getByText(title, { exact: true });
  await expect(h1.or(listTitle)).toBeVisible(options);
}
