import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../helpers/testUsers';

/**
 * MYK9-3730 / MYK9-3864: a show's secretary who presses "Enter a show" on their
 * own dog and picks that show lands in the entry steps with the dog ticked, not
 * on Show Desk, which has no way to enter.
 */
const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const SHOW_NAME = 'Heartland Scent Work Classic';
/** Cooper, the seeded dog secretary@ owns. */
const DOG_ID = 'dededede-0000-0000-0000-000000000046';

async function expectEntryStepsWithDog(page: Page) {
  await page.waitForURL(new RegExp(`/shows/${SHOW_ID}/register\\?dogId=${DOG_ID}`), {
    timeout: 30_000,
  });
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

    await expectEntryStepsWithDog(page);
  });

  test('from a fresh load of the show with the dog in the link', async ({ page }) => {
    await signInAsSecretary(page);
    await page.goto(`/shows/${SHOW_ID}?dogId=${DOG_ID}`);

    await expectEntryStepsWithDog(page);
  });
});
