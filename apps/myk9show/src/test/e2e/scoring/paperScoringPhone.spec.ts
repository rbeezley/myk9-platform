import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsSecretary } from '../helpers/testUsers';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';

// MYK9-3902: on phones the run list was squeezed to a strip beside the score panel and
// "All runs" sat off the right edge. Read-only: it fills the form and never presses Save.
// Seeded isolated target only (the Heartland show's load-fixture class).
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000033';

const SIZES = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

async function open(page: Page, mode: 'split' | 'sequential') {
  await installSharedStagingWriteGuard(page);
  await signInAsSecretary(page);
  await page.goto(`/scoring/classes/${CLASS_ID}/entries?mode=${mode}`);
  await expect(page.getByRole('button', { name: 'All runs' })).toBeVisible({ timeout: 60000 });
}

const runRows = (page: Page) => page.getByTestId('paper-run-list').getByRole('button');

/** Nothing scrolls sideways, and the control is wholly inside the screen's width. */
async function expectWithinWidth(page: Page, control: Locator) {
  await expect(control).toBeVisible();
  const box = (await control.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('html, body, main, main *'))
      .filter(el => {
        const { overflowX } = getComputedStyle(el);
        const scrolls = el === document.documentElement || /auto|scroll/.test(overflowX);
        return scrolls && el.scrollWidth > el.clientWidth + 1;
      })
      .map(el => `${el.tagName}.${el.className} ${el.scrollWidth}>${el.clientWidth}`)
  );
  expect(overflow).toEqual([]);
}

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded isolated target.'
);

for (const size of SIZES) {
  for (const mode of ['split', 'sequential'] as const) {
    test(`paper scoring fits ${size.width}px in ${mode} view`, async ({ page }, testInfo) => {
      await page.setViewportSize(size);
      await open(page, mode);
      await page.screenshot({ path: testInfo.outputPath(`${size.width}-${mode}.png`) });

      await expectNoSidewaysScroll(page);
      await expectWithinWidth(page, page.getByRole('button', { name: 'Q only' }));
      await expectWithinWidth(page, page.getByRole('button', { name: 'All runs' }));
      await page.getByRole('button', { name: 'All runs' }).click();

      if (mode === 'split') {
        const other = runRows(page).nth(1);
        const row = (await other.boundingBox())!;
        // Wide enough to read the armband, call name and breed.
        expect(row.width).toBeGreaterThanOrEqual(240);
        await expect(other).toHaveAttribute('data-active', 'false');
        await other.click();
        await expect(other).toHaveAttribute('data-active', 'true');
        await expect(runRows(page).nth(0)).toHaveAttribute('data-active', 'false');
      } else {
        const position = page.getByText(/^\d+ \/ \d+$/);
        await expect(position).toHaveText(/^1 \//);
        await page.getByRole('button', { name: 'next' }).click();
        await expect(position).toHaveText(/^2 \//);
      }

      await page.locator('button[aria-label="Q"]').click();
      await page.getByLabel('Search Time').fill('4231');
      const saveAndNext = page.getByRole('button', { name: 'Save & Next' });
      await saveAndNext.scrollIntoViewIfNeeded();
      await expect(saveAndNext).toBeInViewport({ ratio: 1 });
      await expectWithinWidth(page, saveAndNext);
      // Enabled and not covered, without pressing it: this spec never saves.
      await saveAndNext.click({ trial: true });
      await page.screenshot({ path: testInfo.outputPath(`${size.width}-${mode}-scored.png`) });
    });
  }
}
