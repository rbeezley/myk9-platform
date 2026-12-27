import { test, expect, type Page } from '@playwright/test';
import { signInAsSecretary } from './uat/shared/auth';

/**
 * MYK9-2836 / MYK9-2837 / MYK9-2851: the Edit Show deep links that name a control
 * (`editFocus=own-premium`, `editFocus=entry-dates`) must leave that control visible inside the
 * open panel, above its footer. jsdom has no layout engine and the unit test stubs
 * `scrollIntoView`, so a hidden 1x1 Switch input (own-premium) and an early scroll before the
 * trial rows loaded (entry-dates) both passed there and failed on a phone and a laptop.
 *
 * Read-only: it opens the editor and measures. It never presses Save.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'laptop', width: 1280, height: 800 },
] as const;

interface Box {
  top: number;
  bottom: number;
}

async function box(locator: ReturnType<Page['locator']>): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('control has no box');
  return { top: b.y, bottom: b.y + b.height };
}

/** Wait until the control stops moving: the scroll and the layout under it have settled. */
async function settled(locator: ReturnType<Page['locator']>): Promise<Box> {
  let last = await box(locator);
  for (let i = 0; i < 40; i += 1) {
    await locator.page().waitForTimeout(100);
    const next = await box(locator);
    if (next.top === last.top && next.bottom === last.bottom && i > 12) return next;
    last = next;
  }
  return last;
}

async function expectVisibleAboveFooter(page: Page, control: ReturnType<Page['locator']>) {
  const panel = page.getByRole('dialog').first();
  const footerButton = panel.getByRole('button', { name: /^Save/ }).first();
  await expect(control).toBeVisible({ timeout: 20000 });
  const at = await settled(control);
  const footer = await box(footerButton);
  const viewport = page.viewportSize();
  const message = JSON.stringify({ at, footerTop: footer.top, viewport });
  expect(at.top, message).toBeGreaterThanOrEqual(0);
  expect(at.bottom, message).toBeLessThanOrEqual(footer.top);
  expect(at.bottom, message).toBeLessThanOrEqual(viewport?.height ?? 0);
}

for (const vp of VIEWPORTS) {
  test(`own-premium deep link shows the switch row @ ${vp.name}`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await signInAsSecretary(
      page,
      `/shows/${SHOW_ID}?edit=true&editTab=premium&editFocus=own-premium`
    );
    const row = page.locator('#show-uses-row-publishesOwnPremium');
    await expectVisibleAboveFooter(page, row);
  });

  test(`entry-dates deep link shows the Entry Period @ ${vp.name}`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await signInAsSecretary(page, `/shows/${SHOW_ID}?edit=true&editFocus=entry-dates`);
    await expectVisibleAboveFooter(page, page.locator('#show-entry-period'));
  });
}
