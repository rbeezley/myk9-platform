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

test('nothing in the class panel is cut off at 200% text on a 320px phone', async ({ page }) => {
  const panel = await openClassPanel(page, '200%');
  await expect.poll(() => cutOff(panel)).toEqual([]);
});

test('at normal text the armband and dog name still share a line', async ({ page }) => {
  const panel = await openClassPanel(page, '100%');
  const row = panel.getByTestId('class-entry-row').first();
  const armband = await row.getByRole('cell').filter({ hasText: /^\d+$/ }).first().boundingBox();
  const dog = await row
    .getByRole('cell')
    .filter({ hasText: /[A-Za-z]/ })
    .first()
    .boundingBox();
  expect(armband && dog && dog.x >= armband.x + armband.width - 1).toBe(true);
  expect(armband && dog && dog.y < armband.y + armband.height).toBe(true);
});
