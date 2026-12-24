import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { openUpcomingShowRows } from './helpers/myShowsRows';

/**
 * MYK9-3294 (was MYK9-3180, MYK9-1913): on My Shows each class row keeps its secondary actions
 * (Change check-in, Change or leave this class, Requirements) in one labelled "Options" menu. The
 * trigger is a 44px button with a visible border, and its items read as plain words. jsdom has no
 * stylesheet, so this reads geometry and computed style in a real browser.
 *
 * Exhibitor-authed and read-only: it opens a menu and closes it, and never picks an item.
 */
const VIEWPORTS = [
  { name: 'phone 390px', width: 390, height: 844 },
  { name: 'desktop 1440px', width: 1440, height: 900 },
] as const;

// The Options menu is on full dog cards only, which My Shows keeps for a show on today; an opened
// upcoming row lists one line per dog and sends class actions to the show page (MYK9-3433 step 4b).
// The seed's show-day fixture always runs today (seed-demo.sql section 19), so the menu is there.
const OPTIONS_BUTTON = 'button[aria-label^="Options for "]';

for (const viewport of VIEWPORTS) {
  test(`${viewport.name}: the class Options menu is a 44px bordered button`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signInAsExhibitor(page, '/exhibitor/entries');
    await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await openUpcomingShowRows(page);

    const trigger = page.locator(OPTIONS_BUTTON).first();
    await expect(
      trigger,
      'seeded exhibitor needs a class row with an Options menu, or this spec proves nothing'
    ).toBeVisible({ timeout: 15_000 });
    await expect(trigger).toHaveText('Options');

    // The seeded exhibitor's page is long, so layout can still be settling: scroll first.
    await trigger.scrollIntoViewIfNeeded({ timeout: 30_000 });
    const box = await trigger.boundingBox({ timeout: 30_000 });
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    const border = await trigger.evaluate(el => getComputedStyle(el).borderTopWidth);
    expect(parseFloat(border)).toBeGreaterThan(0);

    await trigger.click({ timeout: 30_000 });
    const items = page.getByRole('menuitem');
    await expect(items.first()).toBeVisible();
    // Poll: the menu opens with a short zoom, so a first read can be a fraction short.
    for (const item of await items.all()) {
      await expect
        .poll(async () => (await item.boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
    }
    await page.keyboard.press('Escape');
  });
}

/**
 * MYK9-2314: at 390px a class row's "Running order N" stays on one line, no
 * actions line starts or ends on a "·" separator, and the Requirements item
 * reads with a capital R. Geometry is read in a real browser; the jsdom tests
 * only see class names. Read-only: opens Options menus but never picks an item.
 */
test('phone 390px: class row running order is one line, no dangling separator, Requirements item', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await openUpcomingShowRows(page);

  // MYK9-3294: Requirements lives in each row's Options menu; open menus until one holds it.
  const menus = page.locator(OPTIONS_BUTTON);
  await expect(menus.first(), 'seeded exhibitor needs a class row with Options').toBeVisible({
    timeout: 15_000,
  });
  let requirementsText: string | null = null;
  const menuCount = await menus.count();
  for (let i = 0; i < menuCount && requirementsText === null; i++) {
    await menus.nth(i).click();
    const item = page.locator('[role="menuitem"][aria-label^="Requirements for"]');
    if ((await item.count()) > 0) requirementsText = (await item.first().textContent()) ?? '';
    await page.keyboard.press('Escape');
  }
  expect(
    requirementsText,
    'seeded exhibitor needs a resolved class row with a Requirements item'
  ).not.toBeNull();
  expect(requirementsText?.trim()).toBe('Requirements');

  const states = await page.locator('.myk9-entries-class-state').allTextContents();
  expect(states.length).toBeGreaterThan(0);
  for (const text of states) {
    const trimmed = text.trim();
    expect(trimmed.startsWith('·'), `actions line starts with a separator: "${trimmed}"`).toBe(
      false
    );
    expect(trimmed.endsWith('·'), `actions line ends with a separator: "${trimmed}"`).toBe(false);
  }

  const details = await page
    .locator('.myk9-entries-class-when-detail')
    .evaluateAll(els => els.map(el => el.textContent ?? ''));
  expect(details.length).toBeGreaterThan(0);
  for (const text of details) {
    const trimmed = text.trim();
    expect(trimmed.startsWith('·'), `detail line starts with a separator: "${trimmed}"`).toBe(
      false
    );
    expect(trimmed.endsWith('·'), `detail line ends with a separator: "${trimmed}"`).toBe(false);
  }

  // The show "..." menu sits on the heading row, not below it.
  // Today's and past shows keep this header; an upcoming show is a row whose Actions menu sits
  // inside it once opened (MYK9-3433), so there may be none to measure.
  const headers = page.locator('.myk9-entries-show-header');
  const headerCount = await headers.count();
  if (headerCount === 0) {
    test.info().annotations.push({
      type: 'skipped-assertion',
      description: 'Every listed show is an upcoming row; heading-row Actions check not exercised.',
    });
  }
  for (let i = 0; i < headerCount; i++) {
    const { centre, top, bottom } = await headers.nth(i).evaluate(el => {
      const heading = el.querySelector('h3')!.getBoundingClientRect();
      const trigger = el.querySelector('[aria-label^="Actions for"]')!.getBoundingClientRect();
      return {
        centre: trigger.top + trigger.height / 2,
        top: heading.top,
        bottom: heading.bottom,
      };
    });
    expect(centre, 'show actions trigger sits above the heading row').toBeGreaterThanOrEqual(top);
    expect(centre, 'show actions trigger sits below the heading row').toBeLessThanOrEqual(bottom);
  }

  const runningOrders = page.locator('[data-testid="class-row-running-order"]');
  const count = await runningOrders.count();
  if (count === 0) {
    // The seeds (supabase/seed-demo.sql, seed-isolated-e2e-accounts.sql) set run_order on
    // some entries but nothing pins this exhibitor to a row in a running-order state, so
    // the fixture may hold none. Say so rather than pass silently.
    test.info().annotations.push({
      type: 'skipped-assertion',
      description:
        'No class row with a running order for the seeded exhibitor; one-line check not exercised.',
    });
    return;
  }
  const measures = await runningOrders.evaluateAll(els =>
    els.map(el => {
      const container =
        el.closest('.myk9-entries-class-when') ?? el.closest('.myk9-entries-class-row');
      return {
        right: el.getBoundingClientRect().right,
        limit: Math.min(
          (container?.getBoundingClientRect().right ?? Infinity) + 1,
          window.innerWidth
        ),
        height: el.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(el).lineHeight),
      };
    })
  );
  measures.forEach(({ right, limit, height, lineHeight }, i) => {
    expect(right, `running order ${i} overflows its row or the viewport`).toBeLessThanOrEqual(
      limit
    );
    if (Number.isFinite(lineHeight)) {
      expect(height, `running order ${i} wraps onto more than one line`).toBeLessThanOrEqual(
        lineHeight + 1
      );
    }
  });
});

/**
 * MYK9-2325: the same dangling-separator fix as MYK9-2314, on the "Show day is
 * here" banner and the show header lines. At 390px no line of either may start
 * or end on a "·"; with no glyph left in either, none can, so the check is that
 * neither holds one.
 */
test('phone 390px: show header and show-day banner have no separator glyphs', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await openUpcomingShowRows(page);

  const metas = page.locator('.myk9-entries-show-meta');
  expect(await metas.count(), 'seeded exhibitor needs a show header').toBeGreaterThan(0);
  const metaTexts = await metas.allTextContents();
  for (const text of metaTexts) {
    expect(text.includes('·'), `show header meta holds a separator glyph: "${text}"`).toBe(false);
  }

  const banner = page.locator(
    'section[aria-label^="Show today"], section[aria-label="Shows today"]'
  );
  if ((await banner.count()) === 0) {
    test.info().annotations.push({
      type: 'skipped-assertion',
      description: 'No show-day banner for the seeded exhibitor today; banner check not exercised.',
    });
    return;
  }
  // The show's own name may hold a "·" (the seeded fixture's does), so check the separator spans
  // and the facts line, not the whole banner text.
  const glyphs = await banner.first().locator('span[aria-hidden="true"]').allTextContents();
  expect(
    glyphs.filter(t => t.trim() === '·'),
    'banner separator spans'
  ).toEqual([]);
  const facts = (await banner.first().locator('p').allTextContents()).join(' ');
  expect(facts.includes('·'), `banner facts line holds a separator glyph: "${facts}"`).toBe(false);
});
