import { expect, test } from '@playwright/test';
import { installSharedStagingWriteGuard } from './helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from './helpers/testUsers';
import { expandReportPhases } from './helpers/reportPhases';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';

/**
 * The Reports preview is a fixed 8.5in letter page. On a phone it must scroll sideways inside its
 * own bounded container, with every column reachable, and never push the page wider (MYK9-3079).
 * Ribbon Counts is the report whose right-hand columns (2nd to Total) were clipped off-screen.
 */

const SHOW_ID = '4584f257-19b5-4016-aae6-5e7827b769cb';
const PHONE = { width: 375, height: 812 } as const;

test('Ribbon Counts preview scrolls inside its container at 375px (MYK9-3079)', async ({
  page,
}) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize(PHONE);
  await signInAsSecretary(page, `/shows/${SHOW_ID}/reports`);
  await page.goto(`/shows/${SHOW_ID}/reports`);
  await expandReportPhases(page);
  await page
    .getByTestId('report-card')
    .filter({ hasText: 'Ribbon Counts' })
    .first()
    .getByRole('button')
    .first()
    .click();

  const frame = page.frameLocator('iframe[title="Report Preview"]');
  const totalHeader = frame.getByRole('columnheader', { name: 'Total' }).first();
  await expect(totalHeader).toBeAttached({ timeout: 15_000 });

  await expectNoHorizontalOverflow(page, 'Reports page with Ribbon Counts');

  const region = page.getByRole('region', { name: 'Report preview scroll area' });
  const box = await region.boundingBox();
  expect(box, 'the preview scroll area is laid out').not.toBeNull();
  expect(box!.x + box!.width, 'scroll area fits the phone viewport').toBeLessThanOrEqual(
    PHONE.width + 1
  );
  const { clientWidth, scrollWidth } = await region.evaluate(el => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(scrollWidth, 'the letter-wide page scrolls inside the area').toBeGreaterThan(clientWidth);

  // Scrolled to the end, the last column sits inside the area.
  await region.evaluate(el => el.scrollTo({ left: el.scrollWidth }));
  await expect
    .poll(async () => {
      const total = await totalHeader.boundingBox();
      const area = await region.boundingBox();
      if (!total || !area) return false;
      return total.x + total.width <= area.x + area.width + 1;
    })
    .toBe(true);
});
