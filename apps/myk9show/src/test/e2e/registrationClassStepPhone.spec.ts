import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { LIVE_REGISTRATION_SHOW_ID } from './uat/shared/seededShows';

/**
 * MYK9-3871: on a phone, a trial header with classes picked keeps its name, type and judge at full
 * width, and a class is picked by a tap anywhere on its row. jsdom cannot measure layout.
 */
test.describe('registration class step on a phone', () => {
  test.setTimeout(120_000);

  test('phone-375x812', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const registrationPath = `/shows/${LIVE_REGISTRATION_SHOW_ID}/register`;
    await signInAsExhibitor(page, registrationPath);
    await page.goto(registrationPath, { waitUntil: 'domcontentloaded' });

    await page
      .getByRole('checkbox', { name: /^Select / })
      .first()
      .click({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Next' }).click();

    const classBox = page.getByRole('checkbox', { name: /^Enter /, disabled: false });
    await expect(classBox.first()).toBeVisible({ timeout: 30_000 });
    const row = page.locator('.myk9-level-chip', {
      has: page.getByRole('checkbox', { name: 'Enter Acorn in Buried Master' }),
    });
    const rowBox = await row.boundingBox();
    expect(rowBox).not.toBeNull();
    expect(rowBox!.height, 'the class row is the tap target').toBeGreaterThanOrEqual(43.5);
    // A tap on the far end of the row, well away from the tick, picks the class. A draft left
    // by an earlier run may already hold it, so untick it first.
    const tick = row.getByRole('checkbox');
    const farEnd = { position: { x: rowBox!.width - 8, y: rowBox!.height / 2 } };
    await expect(tick).toBeEnabled();
    if (await tick.isChecked()) {
      await row.click(farEnd);
      await expect(tick).not.toBeChecked();
    }
    await row.click(farEnd);
    await expect(tick).toBeChecked();

    const count = page.getByText(/^\d+ class(es)? picked$/).first();
    await expect(count).toBeVisible();
    const header = page.locator('button[aria-expanded]').filter({ has: count });
    const dayBox = await header.getByTestId('trial-day-label').boundingBox();
    const countBox = await count.boundingBox();
    expect(dayBox).not.toBeNull();
    expect(countBox).not.toBeNull();
    // Under the text and lined up with it, so the name, type and judge keep the full width.
    expect(countBox!.y).toBeGreaterThan(dayBox!.y + dayBox!.height);
    expect(Math.abs(countBox!.x + 24 - dayBox!.x), 'count lines up with the day').toBeLessThan(2);

    await testInfo.attach('class-step-phone', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    if (process.env.DOG_STEP_SHOT_DIR) {
      await header.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `${process.env.DOG_STEP_SHOT_DIR}/class-step-phone-375x812.png`,
      });
    }
  });
});
