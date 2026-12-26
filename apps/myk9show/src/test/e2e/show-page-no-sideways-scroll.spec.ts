import { expect, test } from '@playwright/test';
import { installSharedStagingWriteGuard } from './helpers/sharedStagingWriteGuard';
import { signInAsExhibitor, signInAsSecretary } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';
import { keepBrowserStorage } from './helpers/keptBrowserStorage';

/**
 * The exhibitor's show page must not pan sideways on a phone (MYK9-1192).
 * At 390x844 `/shows/<id>` measured scrollWidth 455. The tab strip scrolls
 * inside its own overflow-x-auto container; the real culprit was a schedule
 * row (WhereToBe) whose non-shrinking result chip pushed its chevron to x=455.
 * Only rendered geometry can see this.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const PHONE = { width: 390, height: 844 } as const;
/** A seeded class of the Classic show; focusing it opens its class panel. */
const FOCUSED_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000033';

test('exhibitor show page has no horizontal scroll at 390px (MYK9-1192)', async ({ page }) => {
  await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
  await page.setViewportSize(PHONE);
  await signInAsExhibitor(page, `/shows/${SHOW_ID}`);
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
  // Positive control: without a rendered schedule row the width check proves nothing. A row is a
  // link whose accessible name is the class first and the armband last ("... — Armband 2001").
  const expectPhoneWidth = async (view: string) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `document scrollWidth must fit the 390px viewport (${view})`
    ).toBeLessThanOrEqual(PHONE.width);
    await expectNoHorizontalOverflow(page, `exhibitor show page, ${view}`);
  };
  // "By dog" is what the tab opens on; positive control: a dog's card rendered.
  await page.getByText('By dog', { exact: true }).click();
  await expect(page.locator('[data-dog-card-anchor]').first()).toBeVisible();
  await expectPhoneWidth('By dog');
  // The schedule rows live under "By day".
  await page.getByText('By day', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Where to be & when' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Armband \d+$/ }).first()).toBeVisible();

  await expectPhoneWidth('By day');
});

/**
 * The secretary's Overview must not pan sideways on a phone either (MYK9-1322). At 375px with a
 * class focused it measured scrollWidth 423: the stacked cockpit grid had no explicit column, so
 * its one track took the min-content of the focused class's one-line "Class work" links (since replaced by the Actions menu, MYK9-1796).
 */
test('secretary Overview with a class focused has no horizontal scroll at 375px (MYK9-1322)', async ({
  page,
}) => {
  const SMALL_PHONE = { width: 375, height: 812 } as const;
  // Default guard: strict mode would also refuse the secretary page's read RPCs
  // (get_show_officials, get_secretary_live_entry_count) and render a partial page.
  await installSharedStagingWriteGuard(page);
  await keepBrowserStorage(page);
  await page.setViewportSize(SMALL_PHONE);
  await signInAsSecretary(page, `/shows/${SHOW_ID}?focus=${FOCUSED_CLASS_ID}`);
  await page.goto(`/shows/${SHOW_ID}?focus=${FOCUSED_CLASS_ID}`);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Positive control: the focused class panel (its Actions menu and inline settings fields) rendered.
  // Scoped to the focused class's header: the schedule rows beside it carry class menus of their own.
  await expect(
    page.getByTestId('focused-class-header').getByRole('button', { name: /^Actions for (?!#)/ })
  ).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    'document scrollWidth must fit the 375px viewport'
  ).toBeLessThanOrEqual(SMALL_PHONE.width);
  await expectNoHorizontalOverflow(page, 'secretary Overview');

  // MYK9-2969: the header stack (back button and name, one facts line, one device row, text tabs)
  // leaves the working content in the top third of the phone. It measured 390-430px before.
  const tabStripBottom = await page
    .getByRole('tablist')
    .first()
    .evaluate(el => el.getBoundingClientRect().bottom);
  // MYK9-3276: 260 predates the status line's then 44px "Hide show from exhibitors" button (in the show menu since MYK9-3498) and the
  // publishing nudge under it (MYK9-3190, both deliberate touch targets), so the stack now holds the
  // name, the dates, those two rows and the device row, which wraps its avatar in some sync states.
  // 360 is the top 45% of the phone; the entries still start in the first screen.
  expect(tabStripBottom, 'the show tab strip ends by y=360 at 375px').toBeLessThanOrEqual(360);

  // Inside the page, every inline settings field stays within the header card (the walk's second
  // finding: values ran past the card's right edge once the column narrowed).
  const settings = page.getByTestId('focused-class-header');
  const card = await settings.boundingBox();
  expect(card, 'class header card must render').not.toBeNull();
  const overruns = await settings.evaluate(el => {
    const edge = el.getBoundingClientRect().right;
    return [...el.querySelectorAll('dd *')]
      .filter(
        c => c.getBoundingClientRect().width > 0 && c.getBoundingClientRect().right > edge + 0.5
      )
      .map(c => `${c.tagName} "${(c.textContent ?? '').trim().slice(0, 30)}"`);
  });
  expect(overruns, 'no settings field may pass the card edge').toEqual([]);
});

/**
 * Lunch orders and Judge supplies open in a 448px side panel, even on a wide window (MYK9-2100).
 * At 1280x800 the Lunch orders "Add person" form took its three-column layout from the window's
 * `sm:` breakpoint, so its content measured 456px in a 437px panel and "Add to list" ended past
 * the panel's right edge. Opening a tool reads only; nothing here adds a person.
 */
const SIDE_PANEL_SIZES = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;
/** `ready` is text only the tool's loaded content shows, never the panel title. */
const SIDE_PANEL_TOOLS = [
  { id: 'lunch-orders', ready: /Add to list/ },
  { id: 'judge-supplies', ready: /Pat Donovan/ },
] as const;

for (const size of SIDE_PANEL_SIZES) {
  for (const tool of SIDE_PANEL_TOOLS) {
    test(`${tool.id} side panel has no horizontal scroll at ${size.width}px (MYK9-2100)`, async ({
      page,
    }) => {
      await installSharedStagingWriteGuard(page);
      await page.setViewportSize(size);
      const path = `/shows/${SHOW_ID}?tool=${tool.id}`;
      await signInAsSecretary(page, path);
      await page.goto(path);
      const panel = page.getByRole('dialog').last();
      // Positive control: the tool's own content rendered, so the width check measures it.
      await expect(panel.getByText(tool.ready).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1000);

      const result = await panel.evaluate(el => {
        const edge = el.getBoundingClientRect().right;
        const sideways = [...el.querySelectorAll<HTMLElement>('*')]
          .filter(c => /(auto|scroll)/.test(getComputedStyle(c).overflowX))
          .filter(c => c.scrollWidth > c.clientWidth + 1)
          .map(c => `${c.tagName} ${c.scrollWidth}>${c.clientWidth}`);
        const pastEdge = [...el.querySelectorAll('button')]
          .filter(b => b.getBoundingClientRect().width > 0)
          .filter(b => b.getBoundingClientRect().right > edge + 0.5)
          .map(b => (b.textContent ?? '').trim().slice(0, 30));
        return { sideways, pastEdge };
      });
      expect(result.sideways, 'the panel must not scroll sideways').toEqual([]);
      expect(result.pastEdge, 'no button may pass the panel edge').toEqual([]);
    });
  }
}

/**
 * MYK9-3589: docked Help narrows a desktop page, and the show tabs cut "Needs Attention" to
 * "Need..." and pushed Details off the edge. Only rendered geometry can see this.
 */
for (const width of [1280, 1366]) {
  test(`show tabs stay readable at ${width}px with Help docked (MYK9-3589)`, async ({ page }) => {
    await installSharedStagingWriteGuard(page);
    await keepBrowserStorage(page);
    await page.setViewportSize({ width, height: 820 });
    await signInAsSecretary(page, `/shows/${SHOW_ID}`);
    await page.goto(`/shows/${SHOW_ID}`);
    const strip = page.locator('.show-workbench [role="tablist"]');
    await expect(strip.getByRole('tab')).toHaveCount(6, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/has-docked-panel/);

    // The count arrives after the first paint and is what crowded the label: measure with it in.
    await expect(strip.getByRole('tab', { name: /^Needs Attention, .*\d+ tasks?/ })).toBeVisible({
      timeout: 30_000,
    });

    // Both checks retry together, so neither reads the strip before it has re-laid out.
    await expect(async () => {
      expect(
        await strip.evaluate(el => el.scrollWidth - el.clientWidth),
        'the tab strip has nothing to scroll'
      ).toBeLessThanOrEqual(0);
      const cut = await strip.getByRole('tab').evaluateAll(tabs =>
        tabs.flatMap(tab =>
          Array.from(tab.querySelectorAll('span'))
            .filter(span => span.scrollWidth > span.clientWidth + 1 && span.clientWidth > 0)
            .map(span => span.textContent)
        )
      );
      expect(cut, 'no tab label is truncated').toEqual([]);
    }).toPass({ timeout: 10_000 });
  });
}
