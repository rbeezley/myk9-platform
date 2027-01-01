import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { LIVE_REGISTRATION_SHOW_ID } from './uat/shared/seededShows';
import { preventSharedEntryWrites } from './registration/mockEntryCart';
import { applyRegistrationClock, SEEDED_SEARCH_DOGS } from './registration/seedRoster';

/**
 * MYK9-3894: on a phone with enlarged text, each payment option keeps its wording wide enough
 * to read and inside its card. jsdom cannot measure layout.
 */
test.describe('registration payment options on a phone with large text', () => {
  test.setTimeout(120_000);

  test('phone-375x812', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await applyRegistrationClock(page);
    await preventSharedEntryWrites(page, {});
    // Card is offered only for a club that can take it; the seeded club has no Stripe account.
    await page.route('**/rest/v1/rpc/can_accept_online_entry_payment**', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: 'true' })
    );
    // Other runs' entries raise "who handles" questions that would hold the class step.
    await page.route('**/rest/v1/entries**', route =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
        : route.fallback()
    );
    const registrationPath = `/shows/${LIVE_REGISTRATION_SHOW_ID}/register`;
    await signInAsExhibitor(page, registrationPath);
    await page.goto(registrationPath, { waitUntil: 'domcontentloaded' });

    const { callName } = SEEDED_SEARCH_DOGS.willow;
    await page.getByRole('checkbox', { name: `Select ${callName}` }).click({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Next' }).click();
    await page
      .getByRole('checkbox', { name: new RegExp(`^Enter ${callName} in `), disabled: false })
      .first()
      .click({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Next' }).click();

    const methods = page.getByRole('group', { name: 'Payment method' });
    const card = methods.getByRole('button', { name: /Credit\/Debit Card/ });
    await expect(card).toBeVisible({ timeout: 30_000 });

    for (const width of [320, 375]) {
      for (const textSize of [100, 150, 200]) {
        await page.setViewportSize({ width, height: 812 });
        await page.evaluate(size => {
          document.documentElement.style.fontSize = `${size}%`;
        }, textSize);
        const layout = await methods.evaluate(group => ({
          // The wording column of each option: before the fix it was 0 to 25 px at 150%.
          textWidths: [...group.querySelectorAll('button[aria-pressed] p')].map(
            p => p.parentElement!.getBoundingClientRect().width
          ),
          spilling: [...group.querySelectorAll('*')].filter(
            el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1
          ).length,
        }));
        const label = `${width}px at ${textSize}% text`;
        expect(layout.textWidths.length, label).toBeGreaterThan(1);
        expect(Math.min(...layout.textWidths), label).toBeGreaterThanOrEqual(120);
        expect(layout.spilling, label).toBe(0);
      }
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '150%';
    });
    await card.scrollIntoViewIfNeeded();
    await testInfo.attach('payment-options-large-text', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
});
