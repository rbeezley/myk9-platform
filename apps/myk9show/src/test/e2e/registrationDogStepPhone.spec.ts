import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { LIVE_REGISTRATION_SHOW_ID } from './uat/shared/seededShows';

/**
 * MYK9-2990: the exhibitor's dog step shows a complete dog above the fixed summary bar on a phone.
 * Read-only (selects nothing, saves nothing). jsdom cannot measure layout.
 *
 * MYK9-3900: the seeded show belongs to a practice club, so a "Practice show" note sits above the
 * step and arrives with the show's download. The clearance promise is for a real club's show, which
 * has no note, so the note is taken out of layout here, whenever it arrives.
 */
const PRACTICE_NOTE = '[role="note"][aria-label="Practice show"]';
const VIEWPORTS = [
  { id: 'phone-375x812', width: 375, height: 812 },
  { id: 'tablet-768x850', width: 768, height: 850 },
  { id: 'desktop-1366x850', width: 1366, height: 850 },
] as const;

test.describe('registration dog step shows the first dog above the footer', () => {
  test.setTimeout(90_000);

  for (const viewport of VIEWPORTS) {
    test(viewport.id, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const registrationPath = `/shows/${LIVE_REGISTRATION_SHOW_ID}/register`;
      await signInAsExhibitor(page, registrationPath);
      await page.goto(registrationPath, { waitUntil: 'domcontentloaded' });
      await page.addStyleTag({ content: `${PRACTICE_NOTE} { display: none !important; }` });

      await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
        timeout: 30_000,
      });
      const firstDog = page.locator('.myk9-dog-card').first();
      await expect(firstDog).toBeVisible({ timeout: 30_000 });

      // One compact stepper: a "Step N of T" line and one segment per step, no second rail.
      await expect(page.getByText('Step 1 of 4', { exact: true })).toBeVisible();
      await expect(page.getByTestId('wizard-step-circle-0')).toHaveCount(0);

      // MYK9-3871: on a phone Add a dog sits under the search box; wider, they share a row.
      const search = page.getByRole('textbox', { name: 'Search dogs by call name' });
      const add = page.getByRole('button', { name: 'Add a dog' });
      const searchBox = await search.boundingBox();
      const addBox = await add.boundingBox();
      expect(searchBox).not.toBeNull();
      expect(addBox).not.toBeNull();
      if (viewport.width < 640) {
        expect(addBox!.y).toBeGreaterThanOrEqual(searchBox!.y + searchBox!.height);
      } else {
        expect(
          Math.abs(searchBox!.y + searchBox!.height / 2 - (addBox!.y + addBox!.height / 2))
        ).toBeLessThan(8);
      }
      expect(addBox!.height).toBeGreaterThanOrEqual(43.5);

      // The whole placeholder is readable inside the search box's padding.
      const spare = await search.evaluate((input: HTMLInputElement) => {
        const style = getComputedStyle(input);
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return room - context.measureText(input.placeholder).width;
      });
      expect(spare, 'the search placeholder is not truncated').toBeGreaterThanOrEqual(0);

      // Each dog checkbox answers a tap anywhere in a 44px square around its tick.
      const checkbox = firstDog.getByRole('checkbox');
      const missed = await checkbox.evaluate(el => {
        const box = el.getBoundingClientRect();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        return [
          [-21, -21],
          [21, -21],
          [-21, 21],
          [21, 21],
        ].filter(([dx, dy]) => !el.contains(document.elementFromPoint(x + dx!, y + dy!))).length;
      });
      expect(missed, 'corners of the 44px square that miss the checkbox').toBe(0);

      // The first dog is fully on screen and, below lg, clear of the fixed summary bar.
      const dogBox = await firstDog.boundingBox();
      expect(dogBox).not.toBeNull();
      expect(dogBox!.y).toBeGreaterThanOrEqual(0);
      if (viewport.width < 1024) {
        const bar = await page.getByTestId('entries-panel-bar').boundingBox();
        expect(bar).not.toBeNull();
        expect(
          dogBox!.y + dogBox!.height,
          `first dog bottom ${dogBox!.y + dogBox!.height} must clear the summary bar top ${bar!.y}`
        ).toBeLessThanOrEqual(bar!.y);
      } else {
        expect(dogBox!.y + dogBox!.height).toBeLessThanOrEqual(viewport.height);
      }

      const overflow = await page.evaluate(() =>
        Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      );
      expect(overflow).toBe(0);

      // Scrolled, the pinned header keeps the whole "Step N of T" line, the draft status and the
      // step buttons on screen, with the buttons inside the header (the collapse starts at the
      // stepper, so nothing is clipped at the top or protrudes below).
      const shell = page.getByTestId('registration-wizard-shell');
      await shell.evaluate(el => el.scrollTo({ top: 600 }));
      await expect.poll(() => shell.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      const shellTop = await shell.evaluate(el => el.getBoundingClientRect().top);
      const stepLine = await page.getByText('Step 1 of 4', { exact: true }).boundingBox();
      const draft = await page.getByTestId('draft-indicator').boundingBox();
      const headerBox = await page.getByTestId('registration-wizard-header').boundingBox();
      const lastStep = await page
        .getByTestId('wizard-step-list')
        .locator('button')
        .last()
        .boundingBox();
      expect(stepLine).not.toBeNull();
      expect(draft).not.toBeNull();
      expect(headerBox).not.toBeNull();
      expect(lastStep).not.toBeNull();
      expect(stepLine!.y, 'Step N of T line is not clipped at the top').toBeGreaterThanOrEqual(
        shellTop - 0.5
      );
      expect(draft!.y, 'draft status is not clipped at the top').toBeGreaterThanOrEqual(
        shellTop - 0.5
      );
      expect(
        lastStep!.y + lastStep!.height,
        'step buttons stay inside the pinned header'
      ).toBeLessThanOrEqual(headerBox!.y + headerBox!.height);
      await shell.evaluate(el => el.scrollTo({ top: 0 }));

      await testInfo.attach(`dog-step-${viewport.id}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      if (process.env.DOG_STEP_SHOT_DIR) {
        await page.screenshot({
          path: `${process.env.DOG_STEP_SHOT_DIR}/dog-step-${viewport.id}.png`,
        });
      }
    });
  }
});
