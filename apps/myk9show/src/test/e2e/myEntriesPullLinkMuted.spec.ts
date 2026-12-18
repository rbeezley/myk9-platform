import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';

/**
 * MYK9-3180 (was MYK9-1913): on My Shows the one "Change or leave this class" door is a brand
 * link like "Check in", never a muted look-alike of the status text, and at least 44px tall. The
 * old "Pull or withdraw…" muted link is now a choice inside the door's sheet. jsdom has no
 * stylesheet, so this reads the computed style in a real browser.
 *
 * Exhibitor-authed and read-only: it opens My Shows and never taps a control.
 */
const VIEWPORTS = [
  { name: 'phone 390px', width: 390, height: 844 },
  { name: 'desktop 1440px', width: 1440, height: 900 },
] as const;

const DOOR_BUTTON = 'button[aria-label^="Change or leave this class"]';

for (const viewport of VIEWPORTS) {
  test(`${viewport.name}: the change-or-leave door is a brand link, 44px tall`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signInAsExhibitor(page, '/exhibitor/entries');
    await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
      timeout: 15_000,
    });

    const link = page.locator(DOOR_BUTTON).first();
    await expect(
      link,
      'seeded exhibitor needs a class row with the door, or this spec proves nothing'
    ).toBeVisible({ timeout: 15_000 });

    const linkColor = await link.evaluate(el => getComputedStyle(el).color);
    const { brand, body } = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.className = 'text-primary';
      document.body.appendChild(probe);
      const brandColor = getComputedStyle(probe).color;
      probe.remove();
      return { brand: brandColor, body: getComputedStyle(document.body).color };
    });
    // A probe that only inherited the body colour proves nothing about the brand token.
    expect(brand, 'text-primary probe must resolve to the brand colour').not.toBe(body);
    expect(linkColor).toBe(brand);

    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
}

/**
 * MYK9-2314: at 390px a class row's "Running order N" stays on one line, no
 * actions line starts or ends on a "·" separator, and the Requirements link
 * reads with a capital R. Geometry is read in a real browser; the jsdom tests
 * only see class names. Read-only: never taps a control.
 */
test('phone 390px: class row running order is one line, no dangling separator, Requirements link', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsExhibitor(page, '/exhibitor/entries');
  await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
    timeout: 15_000,
  });

  const requirements = page.locator('button[aria-label^="Requirements for"]');
  await expect(
    requirements.first(),
    'seeded exhibitor needs a resolved class row with a Requirements link'
  ).toBeVisible({ timeout: 15_000 });
  for (const text of await requirements.allTextContents()) {
    expect(text.trim()).toBe('Requirements');
  }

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
  const headers = page.locator('.myk9-entries-show-header');
  const headerCount = await headers.count();
  expect(headerCount).toBeGreaterThan(0);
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
