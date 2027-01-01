import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../helpers/testUsers';

/**
 * MYK9-3730 / MYK9-3864: a show's secretary who presses "Enter a show" on their
 * own dog and picks that show gets an "Enter <dog>" button on Show Desk, which
 * opens the entry steps with the dog ticked.
 */
const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const SHOW_NAME = 'Heartland Scent Work Classic';
/** Cooper, the seeded dog secretary@ owns. */
const DOG_ID = 'dededede-0000-0000-0000-000000000046';

async function enterFromShowDesk(page: Page) {
  page.on('framenavigated', f => {
    if (f === page.mainFrame())
      console.log('NAV', Date.now() % 100000, f.url().replace(/^.*4173/, ''));
  });
  // Show Desk writes the class it opened on into the link; the dog has to survive that.
  await page.waitForURL(/[?&]focus=/, { timeout: 30_000 });
  await page.getByRole('link', { name: 'Enter Cooper' }).click({ timeout: 30_000 });
  // Show Desk can still be writing its own params as it is left, so the order of the query is
  // not fixed. What matters is the entry page and the dog.
  await page.waitForURL(
    url =>
      url.pathname === `/shows/${SHOW_ID}/register` && url.searchParams.get('dogId') === DOG_ID,
    { timeout: 30_000 }
  );
  await expect(page.getByRole('checkbox', { name: /^Select Cooper/ })).toBeChecked({
    timeout: 30_000,
  });
}

test.describe("Secretary enters their own dog in their own club's show", () => {
  test('from the dog page, through the Shows list, into the entry steps', async ({ page }) => {
    await signInAsSecretary(page, `/dogs/${DOG_ID}`);
    await page.goto(`/dogs/${DOG_ID}`);

    await page.getByRole('link', { name: /enter a show/i }).click();
    await page.waitForURL(/\/shows\?/, { timeout: 30_000 });
    await page
      .locator(`a[href^="/shows/${SHOW_ID}?dogId="][aria-label*="${SHOW_NAME}"]`)
      .first()
      .click();

    await enterFromShowDesk(page);
  });

  test('from a fresh load of the show with the dog in the link', async ({ page }) => {
    await signInAsSecretary(page);
    await page.goto(`/shows/${SHOW_ID}?dogId=${DOG_ID}`);

    await enterFromShowDesk(page);
  });
});
