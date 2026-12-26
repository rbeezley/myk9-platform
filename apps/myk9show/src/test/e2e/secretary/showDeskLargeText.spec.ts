import { UNRESOLVED_TIE_LABEL } from '@myk9/core';
import { expect, test, type Page } from '@playwright/test';
import { isIsolatedTarget } from '../helpers/isolatedFixtures';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';

/**
 * MYK9-3397: on a 320px phone with 200% text, Show Desk's open class panel cut off the entry rows
 * (dog names started past the screen edge) and the Requirements line. A page sideways-scroll check
 * passes through that, because the cut is inside the panel's own boxes, so this measures every
 * piece of text and every control against the boxes that clip it.
 *
 * Read only. Isolated stack: it needs the seeded live show.
 */
test.skip(!isIsolatedTarget(), 'needs the seeded live show; isolated stack only');
test.setTimeout(180_000);
test.use({ viewport: { width: 320, height: 740 }, hasTouch: true });

async function openClassPanel(page: Page, textSize: string) {
  await installSharedStagingWriteGuard(page);
  await signInAsSecretary(page, `/shows/${LIVE_SECRETARY_SHOW_ID}`);
  const panel = page.getByTestId('cockpit-inline-focus');
  await expect(panel.getByTestId('class-entry-row').first()).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByTestId('focused-class-requirements')).toContainText('Time limit');
  await expect(panel.getByTestId('focused-class-requirements')).not.toContainText('Loading');
  await page.evaluate(size => {
    document.documentElement.style.fontSize = size;
  }, textSize);
  return panel;
}

/** Text and controls in the panel that stick out of the screen or of a box that clips them. */
function cutOff(panel: ReturnType<Page['getByTestId']>) {
  return panel.evaluate(root => {
    const painted = (el: Element) => {
      const box = el.getBoundingClientRect();
      return (
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        box.width > 1 &&
        box.height > 1 &&
        // The column headings are screen-reader only on a phone.
        !el.closest('thead')
      );
    };
    const found: string[] = [];
    const check = (rect: DOMRect, el: Element, label: string) => {
      let left = 0;
      let right = document.documentElement.clientWidth;
      for (let box: Element | null = el; box; box = box.parentElement) {
        if (getComputedStyle(box).overflowX === 'visible') continue;
        const bounds = box.getBoundingClientRect();
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
      }
      const over = Math.max(rect.right - right, left - rect.left);
      if (over > 1) found.push(`${Math.round(over)}px: ${label}`);
    };
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement;
      const text = node.textContent?.trim();
      if (!el || !text || !painted(el) || el.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) check(rect, el, text.slice(0, 40));
    }
    for (const el of root.querySelectorAll('button, a')) {
      if (painted(el)) check(el.getBoundingClientRect(), el, el.getAttribute('aria-label') ?? '');
    }
    return [...new Set(found)];
  });
}

/**
 * Where the first row's armband cell and dog name sit. Both are named by test id: picking them by
 * what they say let a later cell stand in for a hidden dog name.
 */
async function firstRowBoxes(panel: ReturnType<Page['getByTestId']>) {
  const row = panel.getByTestId('class-entry-row').first();
  const name = row.getByTestId('class-entry-dog-name');
  await expect(name).toBeVisible();
  const armband = await row.getByTestId('class-entry-armband').boundingBox();
  const dog = await name.boundingBox();
  if (!armband || !dog) throw new Error('The first entry row has no armband or dog name');
  return { armband, dog };
}

test('nothing in the class panel is cut off at 200% text on a 320px phone', async ({ page }) => {
  const panel = await openClassPanel(page, '200%');
  await expect.poll(() => cutOff(panel)).toEqual([]);
  // The clipping check skips anything with no box, so say outright that the row stacked.
  const { armband, dog } = await firstRowBoxes(panel);
  expect(dog.width).toBeGreaterThan(1);
  expect(dog.height).toBeGreaterThan(1);
  expect(dog.y).toBeGreaterThanOrEqual(armband.y + armband.height - 1);
});

test('at normal text the armband and dog name still share a line', async ({ page }) => {
  const panel = await openClassPanel(page, '100%');
  const { armband, dog } = await firstRowBoxes(panel);
  expect(dog.x).toBeGreaterThanOrEqual(armband.x + armband.width - 1);
  expect(dog.y).toBeLessThan(armband.y + armband.height);
});

// A finished class adds the results table, the paperwork list and the judge's-initials notice.
const FINISHED_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000040'; // seeded complete, not initialled

test('a finished class without judge initials is not cut off at 200% text', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await signInAsSecretary(
    page,
    `/shows/${LIVE_SECRETARY_SHOW_ID}?focus=${FINISHED_CLASS_ID}&anchor=${FINISHED_CLASS_ID}`
  );
  const panel = page.getByTestId('cockpit-inline-focus');
  await expect(panel.getByTestId('focused-class-results-bar')).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByText("still needs the judge's initials")).toBeAttached();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  // The entries and the paperwork records are folded away until asked for.
  for (const details of await panel.locator('details').all()) {
    await details.evaluate(el => ((el as HTMLDetailsElement).open = true));
  }
  await expect(panel.getByRole('link', { name: /^Fix score for/ }).first()).toBeVisible();
  // Say outright that each part is on screen: the clipping check passes over what is not.
  await expect(
    panel.getByRole('checkbox', { name: 'Select Armband labels to print' })
  ).toBeVisible();
  await expect(panel.getByText("still needs the judge's initials")).toBeVisible();
  await expect(panel.getByTestId('class-entry-row').first()).toBeVisible();
  // A scored dog's check-in is locked, and its wrapped button was one of the cut-off controls.
  await expect(
    panel.getByRole('button', { name: /^Check-in for .+, locked$/ }).first()
  ).toBeVisible();
  await expect.poll(() => cutOff(panel)).toEqual([]);
});

// MYK9-3552: seven columns side by side scrolled sideways on a phone, hiding Time, Faults and Fix.
// The clipping check above measures at 200% text only, where the rows were already stacked.
for (const width of [320, 390]) {
  test(`a finished class's results need no sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await installSharedStagingWriteGuard(page);
    await signInAsSecretary(
      page,
      `/shows/${LIVE_SECRETARY_SHOW_ID}?focus=${FINISHED_CLASS_ID}&anchor=${FINISHED_CLASS_ID}`
    );
    const scores = page.getByTestId('cockpit-inline-focus').getByRole('table');
    await expect(scores.getByRole('link', { name: /^Fix score for/ }).first()).toBeVisible({
      timeout: 90_000,
    });
    await expect(scores.getByText('0:52.40')).toBeVisible();
    await expect.poll(() => cutOff(scores)).toEqual([]);
    // An unresolved tie makes the place label long. No seeded class has one, so write it in: the
    // dog's name must drop to its own line, not be squeezed into what is left beside it.
    const cells = scores.getByRole('row').nth(1).getByRole('cell');
    await cells.first().evaluate((el, label) => (el.textContent = label), UNRESOLVED_TIE_LABEL);
    await expect.poll(async () => (await cells.nth(2).boundingBox())?.width).toBeGreaterThan(90);
    await expect.poll(() => cutOff(scores)).toEqual([]);
  });
}
