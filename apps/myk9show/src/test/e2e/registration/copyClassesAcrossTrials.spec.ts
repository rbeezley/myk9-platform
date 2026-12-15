/**
 * MYK9-3092 — "Apply to all trials" on the exhibitor class step, at desktop and phone width.
 *
 * Heartland (show ...010) runs four trials that offer the same classes. The exhibitor picks one
 * class in the first trial, presses "Apply to all trials", sees what was added (and what was
 * left out and why), and one tap of Undo returns the selection to exactly where it started.
 * The phone run also asserts the stacked layout holds: no sideways scroll, and a tap target
 * of at least 44px on the new buttons.
 *
 * The test releases every class it selected through the UI before it ends.
 */

import { expect, test, type Page } from '@playwright/test';
import { signInAsExhibitor } from '../helpers/testUsers';
import {
  chipById,
  chipClassId,
  clickClearOfStickyChrome,
  enabledClassChips,
  selectedClassChips,
  selectFirstDogAndContinue,
  waitForChipsToSettle,
} from './wizardChips';

test.describe.configure({ mode: 'serial', timeout: 240000 });

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 375, height: 812 },
] as const;

async function openClassStep(page: Page): Promise<void> {
  await signInAsExhibitor(page, `/shows/${SHOW_ID}/register`);
  await selectFirstDogAndContinue(page);
  await expect(page.getByRole('heading', { name: 'Select Classes', exact: true })).toBeVisible({
    timeout: 30000,
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`copy classes across trials, ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('Apply to all trials adds the class to the other trials and Undo takes it back', async ({
      page,
    }) => {
      await openClassStep(page);
      expect(await waitForChipsToSettle(page), 'a class must be left to add').toBeGreaterThan(0);

      const selectedBefore = await selectedClassChips(page).count();
      const id = await chipClassId(enabledClassChips(page).first());
      expect(id, 'the chip must carry a chip-<classId> id').not.toBe('');
      const chip = chipById(page, id);
      await clickClearOfStickyChrome(page, chip);
      await expect(chip.and(page.locator('[data-checked]'))).toHaveCount(1, { timeout: 25000 });

      try {
        const apply = page.getByRole('button', { name: /Apply to all trials/ }).first();
        await expect(apply).toBeVisible();
        await apply.scrollIntoViewIfNeeded();

        if (viewport.name === 'phone') {
          const box = await apply.boundingBox();
          expect(box?.height ?? 0, 'tap target at least 44px tall').toBeGreaterThanOrEqual(44);
          expect(box?.width ?? 0, 'the button fills the row on a phone').toBeGreaterThan(200);
        }

        await clickClearOfStickyChrome(page, apply);
        const result = page.getByTestId('class-copy-result');
        await expect(result).toBeVisible({ timeout: 30000 });
        await expect(result).toContainText(/Added \d+ class/);

        // More chips are selected than the one this test clicked.
        await expect
          .poll(() => selectedClassChips(page).count(), { timeout: 25000 })
          .toBeGreaterThan(selectedBefore + 1);

        if (viewport.name === 'phone') {
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
          );
          expect(overflow, 'no sideways scroll on a phone').toBeLessThanOrEqual(0);
        }

        await clickClearOfStickyChrome(page, result.getByRole('button', { name: 'Undo' }));
        await expect(result).toBeHidden({ timeout: 25000 });
        await expect
          .poll(() => selectedClassChips(page).count(), { timeout: 25000 })
          .toBe(selectedBefore + 1);
      } finally {
        // Release what this test selected, even when an assertion above failed: first take back
        // anything the copy added, then the chip this test clicked.
        const leftover = page
          .getByTestId('class-copy-result')
          .getByRole('button', { name: 'Undo' });
        if ((await leftover.count()) > 0) {
          await clickClearOfStickyChrome(page, leftover);
          await expect(page.getByTestId('class-copy-result')).toBeHidden({ timeout: 25000 });
        }
        if ((await chip.and(page.locator('[data-checked]')).count()) > 0) {
          await clickClearOfStickyChrome(page, chip);
          await expect(chip.and(page.locator('[data-checked]'))).toHaveCount(0, {
            timeout: 25000,
          });
        }
      }
    });
  });
}
