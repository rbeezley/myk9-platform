import { expect, test } from '@playwright/test';

// MYK9-2728 / MYK9-2730: Find Shows Map view pins are findable by role and
// name, and a venue holding several shows opens a popup listing each one.
const SINGLE_PIN = /, (entries open|closing soon|not accepting entries)$/i;
const GROUP_PIN = /^\d+ shows at /i;

test.describe('Find Shows map pins', () => {
  test('every pin has an accessible name', async ({ page }) => {
    await page.goto('/shows?view=map');

    const pins = page.getByRole('button', {
      name: new RegExp(`${SINGLE_PIN.source}|${GROUP_PIN.source}`, 'i'),
    });
    await expect(pins.first()).toBeVisible({ timeout: 20000 });

    // No pin is left unnamed: every Leaflet marker icon is matched by name above.
    const markerCount = await page.locator('.leaflet-marker-icon[role="button"]').count();
    expect(await pins.count()).toBe(markerCount);
  });

  test('a multi-show venue pin lists every show with a View show link', async ({ page }) => {
    await page.goto('/shows?view=map');

    const groupPin = page.getByRole('button', { name: GROUP_PIN }).first();
    await expect(
      page
        .getByRole('button', { name: new RegExp(`${SINGLE_PIN.source}|${GROUP_PIN.source}`, 'i') })
        .first()
    ).toBeVisible({ timeout: 20000 });
    test.skip(
      (await groupPin.count()) === 0,
      'No venue with more than one listed show in this data'
    );

    await groupPin.click();
    const links = page.locator('.leaflet-popup').getByRole('link', { name: /view show/i });
    expect(await links.count()).toBeGreaterThan(1);
  });
});
