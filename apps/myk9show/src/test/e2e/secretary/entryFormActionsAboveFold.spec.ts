import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import { keepBrowserStorage } from '../helpers/keptBrowserStorage';

/**
 * MYK9-2970: the open entry form leads with its next step. Measured as the secretary meets it:
 * the form opened from the queue and NOT scrolled. Every checklist button, the filled next step
 * among them, is on screen at 1280x800, 1440x900 and a 375px phone, and the form never grows wider than the window (MYK9-2962). Only the form's next step is the filled
 * (primary) button; every other checklist button is outlined or a link. The entry rows start
 * below the checklist and the page's own header, so a laptop reaches them by scrolling the panel:
 * the spec does not promise them above the fold.
 *
 * Read-only: opens the form and measures. Seeded target only (entries 053/054/057 are pending
 * review). It skips unless MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true.
 */

const ENTRIES_PATH = `/secretary/entries/${LIVE_SECRETARY_SHOW_ID}?tab=entries`;

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(120_000);

async function openReviewForm(page: Page, viewport: { width: number; height: number }) {
  await keepBrowserStorage(page);
  await page.setViewportSize(viewport);
  await signInAsSecretary(page, ENTRIES_PATH);
  // Measured as the secretary meets the page: counts loaded. While they load, a notice sits above
  // the tabs and pushes the form down by its own height.
  // The tab's number first: the loading notice can appear after an early "is hidden" check passes.
  await expect(page.getByRole('tab', { name: /Needs Attention/ })).toContainText(/\d/, {
    timeout: 30_000,
  });
  await expect(page.getByText('Entry counts are loading.')).toBeHidden({ timeout: 30_000 });
  const review = page.getByRole('button', { name: /^Review for / }).first();
  await expect(review).toBeVisible({ timeout: 30_000 });
  await review.click();
  const form = page.getByRole('region', { name: /^Entry form for / });
  await expect(form).toBeVisible({ timeout: 20_000 });
  return form;
}

const VIEWPORTS = [
  { name: 'laptop 1280x800', width: 1280, height: 800 },
  { name: 'laptop 1440x900', width: 1440, height: 900 },
  { name: 'desktop 1920x1080', width: 1920, height: 1080 },
  { name: 'phone 375x812', width: 375, height: 812 },
];

for (const viewport of VIEWPORTS) {
  test(`entry form next step and first entry are above the fold, ${viewport.name}`, async ({
    page,
  }) => {
    const form = await openReviewForm(page, viewport);
    const checklist = form.getByRole('region', { name: 'To finish this form' });
    await expect(checklist).toBeVisible();

    const filled = checklist.locator('button.bg-primary');
    await expect(filled).toHaveCount(1);
    const box = await filled.first().boundingBox();
    expect(box, 'the next-step button is rendered').not.toBeNull();
    expect(box!.y + box!.height, 'the next-step button is above the fold').toBeLessThanOrEqual(
      viewport.height
    );

    // The form never grows wider than the window.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // With room to spare nothing moves the page: the form fits where it sits, so height added
    // above it cannot be hidden by the scroll that opening a form may do (MYK9-3276).
    if (viewport.width === 1920) {
      const moved = await page.evaluate(() =>
        Array.from(document.querySelectorAll('*')).some(element => element.scrollTop > 0)
      );
      expect(moved, 'opening the form did not scroll').toBe(false);
    }

    // Every checklist action is above the fold, not only the next step: a laptop secretary does
    // not scroll the panel to find Cash or Assign.
    const buttons = checklist.getByRole('button');
    const count = await buttons.count();
    for (let index = 0; index < count; index += 1) {
      const buttonBox = await buttons.nth(index).boundingBox();
      expect(buttonBox, `checklist button ${index} is rendered`).not.toBeNull();
      expect(
        buttonBox!.y + buttonBox!.height,
        `checklist button ${index} is above the fold`
      ).toBeLessThanOrEqual(viewport.height);
      // In the window and not clipped by a scrolling ancestor (the pane or the page).
      await expect(buttons.nth(index), `checklist button ${index} is in view`).toBeInViewport({
        ratio: 1,
      });
    }

    if (process.env.ENTRY_FORM_SHOT_DIR) {
      await page.screenshot({
        path: `${process.env.ENTRY_FORM_SHOT_DIR}/entry-form-${viewport.width}x${viewport.height}.png`,
      });
      await form.screenshot({
        path: `${process.env.ENTRY_FORM_SHOT_DIR}/entry-form-pane-${viewport.width}.png`,
      });
    }
  });
}

// Switching from a short form to a long one: the reveal must judge the one clicked, not the one
// still in the pane (MYK9-3276). Clicks are dispatched so the browser does not scroll to the row
// first: only the app can move the page.
test("laptop 1280x800: switching forms puts the next one's actions on screen", async ({ page }) => {
  await openReviewForm(page, { width: 1280, height: 800 });
  await page
    .getByRole('button', { name: /^Resolve payment for / })
    .first()
    .dispatchEvent('click');
  await expect(page.getByRole('region', { name: /^Entry form for Jordan Ellis/ })).toBeVisible();
  await page.evaluate(() => {
    for (const element of Array.from(document.querySelectorAll('*'))) element.scrollTop = 0;
  });

  await page
    .getByRole('button', { name: /^Review for / })
    .first()
    .dispatchEvent('click');
  const checklist = page
    .getByRole('region', { name: /^Entry form for Casey Morgan/ })
    .getByRole('region', { name: 'To finish this form' });
  await expect(checklist.getByRole('button').last()).toBeInViewport({ ratio: 1 });
});
