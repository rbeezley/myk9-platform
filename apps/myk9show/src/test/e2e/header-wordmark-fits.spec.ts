import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAsExhibitor, signInAsSecretary } from './helpers/testUsers';
import { installExhibitorFixture } from './helpers/exhibitorFixture';
import { installSecretaryFixture, SECRETARY_FIXTURE_SHOW_ID } from './helpers/secretaryFixture';
import { RECOVERABLE_CART_LOOKUP_SELECT_PARAM } from '@/store/cartStore.pickCart.constants';

/**
 * The header brand must never render as "myK9S…".
 *
 * Signed in, the right-hand icon buttons left the wordmark 75px of the 114px
 * it needs at 375px, so it truncated at every phone width. Measuring the
 * SOURCE (class names) cannot see that; only rendered geometry can.
 */

const PHONE_WIDTHS = [360, 375, 390, 414] as const;
// Below 360 the wordmark is deliberately hidden and the mark carries the brand.
const NARROW_WIDTH = 320;

// Where the secretary case measures the header Actions button. The exhibitor
// cases above are BLIND to it (MYK9-630): it never renders on
// `/exhibitor/entries`, so the labelled trigger shipped having squeezed the
// wordmark to "myK9S..." at every phone width with nothing red.
//
// A GLOBAL route, not a show. For a secretary the button renders here from
// role alone (its Create section: "Add Show", "Add Dog"...), and the trigger is the
// same component at the same width on every route. This case used to open the
// seeded show `dededede-…0010`; when staging was emptied on 2026-09-20 that
// show vanished, the page fell to "We couldn't load this show", the button
// withdrew, and a header-geometry spec went red over missing data
// (docs/plan-hermetic-e2e-fixtures.md).
const SECRETARY_ROUTE = '/secretary/dashboard';

/**
 * Intrinsic width of the wordmark, measured by cloning the live node so every
 * class, tracking value and inherited style comes with it, then lifting only
 * the width constraint. `scrollWidth` is NOT usable here: on a clipped box it
 * reports the clipped width, so it under-reports exactly where it matters.
 */
async function measureWordmark(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav');
    if (!nav) throw new Error('header nav not found — selector drifted');
    const span = [...nav.querySelectorAll('span')].find(
      s => s.textContent?.trim() === 'myK9Show'
    ) as HTMLElement | undefined;

    const markVisible = (() => {
      const img = nav.querySelector('img');
      return !!img && img.getBoundingClientRect().width > 0;
    })();

    if (!span || span.getBoundingClientRect().width === 0) {
      return { rendered: false, markVisible, needs: 0, has: 0, control: 'n/a' };
    }

    const intrinsic = (text: string) => {
      const clone = span.cloneNode(true) as HTMLElement;
      clone.textContent = text;
      clone.style.cssText =
        'position:fixed;left:-9999px;top:0;white-space:nowrap;width:auto;max-width:none;overflow:visible';
      span.parentElement!.appendChild(clone);
      const w = clone.getBoundingClientRect().width;
      clone.remove();
      return w;
    };

    const needs = intrinsic('myK9Show');
    // Known-answer control: the measurement must respond to string length.
    // Without it a harness that always returns 0 would report a clean pass.
    const control = intrinsic('myK9ShowXXXX') > needs && intrinsic('my') < needs ? 'ok' : 'BROKEN';

    return {
      rendered: true,
      markVisible,
      needs: Math.round(needs),
      has: Math.round(span.getBoundingClientRect().width),
      control,
    };
  });
}

/**
 * Resolve once the Actions trigger has reported the same width twice running,
 * i.e. the header has stopped reflowing.
 */
async function waitForSettledTriggerWidth(trigger: Locator, viewportWidth: number) {
  let previous = -1;
  await expect
    .poll(
      async () => {
        const box = await trigger.boundingBox();
        const current = box ? Math.round(box.width) : -1;
        const settled = current > 0 && current === previous;
        previous = current;
        return settled;
      },
      {
        intervals: [250, 250, 250, 250, 250, 250, 500, 500],
        timeout: 10000,
        message: `@ ${viewportWidth}px: the header never stopped reflowing`,
      }
    )
    .toBe(true);
}

/**
 * MYK9-3344: with enlarged text every header control stays on screen, none overlaps another or
 * spills its label, and the brand (mark or whole wordmark) is never clipped or covered. Text size
 * is set on the root element, which is what the browser's text-size setting scales. `required`
 * names the controls that must be there, so a header that has not finished rendering cannot pass.
 */
async function assertHeaderFitsEnlargedText(page: Page, where: string, required: string[]) {
  // 412 is the common Android width; 640 is where the mark joins the wordmark.
  for (const width of [NARROW_WIDTH, ...PHONE_WIDTHS, 412, 640]) {
    await page.setViewportSize({ width, height: 812 });
    for (const percent of [100, 140, 150, 200]) {
      await page.evaluate(size => {
        document.documentElement.style.fontSize = `${size}%`;
      }, percent);
      // Poll: the menu button and the header label settle a moment after a resize.
      await expect
        .poll(() => headerProblems(page, required), {
          message: `${where} @ ${width}px, ${percent}% text`,
        })
        .toEqual([]);
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
}

function headerProblems(page: Page, required: string[]) {
  return page.evaluate(expected => {
    const nav = document.querySelector('nav');
    if (!nav) return ['header nav not found'];
    const visible = (el: Element) => el.getBoundingClientRect().width > 0;
    const home = nav.querySelector('[aria-label="myK9Show home"]');
    const brand = home ? [...home.querySelectorAll('img, span')].filter(visible) : [];
    const controls = [...nav.querySelectorAll('button, a')].filter(
      el => el !== home && visible(el)
    );
    const name = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '?';
    const problems: string[] = [];
    for (const wanted of expected) {
      if (!controls.some(el => name(el).startsWith(wanted))) problems.push(`${wanted} is missing`);
    }
    // Below 360px a cart hides the brand on purpose; everywhere else it must show.
    const brandHidden = window.innerWidth < 360 && expected.includes('Entry in progress');
    if (!brandHidden && brand.length === 0) problems.push('brand is missing');
    for (const el of brand) {
      if (el.scrollWidth > el.clientWidth + 1) problems.push('wordmark truncated');
    }
    for (const control of controls) {
      const bounds = control.getBoundingClientRect();
      // In-flow text only: badges are absolute and screen-reader text is 1px.
      // Text nodes too: "Sign In" is bare text in its link.
      const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (parent.closest('[class*="absolute"], .sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.width <= 1) continue;
        if (box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5) {
          problems.push(`${name(control)} spills its label`);
        }
      }
    }
    const boxes = [
      ...controls.map(el => ({ label: name(el), box: el.getBoundingClientRect(), target: true })),
      ...brand.map(el => ({ label: 'brand', box: el.getBoundingClientRect(), target: false })),
    ].sort((a, b) => a.box.left - b.box.left);
    boxes.forEach(({ label, box, target }, index) => {
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) {
        problems.push(`${label} passes the screen edge`);
      }
      if (target && (box.width < 43.5 || box.height < 43.5)) {
        problems.push(`${label} is smaller than 44px`);
      }
      const next = boxes[index + 1];
      if (next && next.box.left < box.right - 0.5) problems.push(`${label} covers ${next.label}`);
    });
    return problems;
  }, required);
}

function assertWordmarkFits(m: Awaited<ReturnType<typeof measureWordmark>>, where: string) {
  expect(m.rendered, `${where}: wordmark not rendered`).toBe(true);
  expect(m.control, `${where}: the measurement harness itself is broken`).toBe('ok');
  expect(
    m.has,
    `${where}: wordmark truncated — needs ${m.needs}px, has ${m.has}px`
  ).toBeGreaterThanOrEqual(m.needs);
}

/**
 * MYK9-3561: signed in, the header also holds Help and the account chevron, so on a phone the
 * name gives way to the mark (the owner's call). It is still never clipped.
 */
function assertBrandWhole(m: Awaited<ReturnType<typeof measureWordmark>>, where: string) {
  if (!m.rendered) {
    expect(m.markVisible, `${where}: the mark must carry the brand`).toBe(true);
    return;
  }
  assertWordmarkFits(m, where);
}

test.describe('header wordmark fits', () => {
  test('signed out', async ({ page }) => {
    for (const width of PHONE_WIDTHS) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto('/sign-in');
      await page.getByTestId('credential-input').waitFor();
      assertWordmarkFits(await measureWordmark(page), `signed out @ ${width}`);
      const toggle = page.getByRole('button', { name: /^Switch to (light|dark) mode$/ });
      const bounds = await toggle.boundingBox();
      expect(bounds, `signed out @ ${width}: theme toggle must be visible`).not.toBeNull();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('signed out — enlarged text', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByTestId('credential-input').waitFor();
    await assertHeaderFitsEnlargedText(page, 'signed out', ['Switch to', 'Sign In']);
  });

  test('guest theme choice carries from sign-in to sign-up and reload', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/sign-in');
    await page.getByTestId('credential-input').waitFor();

    const darkButton = page.getByRole('button', { name: 'Switch to dark mode' });
    const lightButton = page.getByRole('button', { name: 'Switch to light mode' });
    if (await lightButton.isVisible()) await lightButton.click();
    await darkButton.click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    const bootTheme = await page.evaluate(() => {
      const stored = localStorage.getItem('myK9Q_settings');
      return stored ? JSON.parse(stored).state.settings.theme : null;
    });
    expect(bootTheme).toBe('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    await page.goto('/sign-up');
    await expect(lightButton).toBeVisible();
    await page.reload();
    await expect(lightButton).toBeVisible();
    await lightButton.click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  });

  test('guest theme choice remains after account sign-in', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByTestId('credential-input').waitFor();

    const lightButton = page.getByRole('button', { name: 'Switch to light mode' });
    if (await lightButton.isVisible()) await lightButton.click();
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    // The fixture stops the /onboarding redirect; see exhibitorFixture.ts.
    await installExhibitorFixture(page);
    await signInAsExhibitor(page, '/exhibitor/entries');

    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  });

  for (const cartCount of [0, 3]) {
    test(`signed in — ${cartCount} cart items`, async ({ page }) => {
      // Fix the read-only badge response, not the shared account's real cart.
      // Its changing cart state used to decide whether CI exercised four controls.
      // The badge reads through the shared recoverable-cart lookup (MYK9-650), so
      // match its exact select and answer with the full row shape it picks from.
      const isCartCount = (url: string) => {
        const request = new URL(url);
        return (
          request.pathname === '/rest/v1/entry_carts' &&
          request.searchParams.get('select') === RECOVERABLE_CART_LOOKUP_SELECT_PARAM
        );
      };
      await page.route('**/rest/v1/entry_carts?*', async route => {
        if (!isCartCount(route.request().url())) return route.continue();
        await route.fulfill({
          json: [
            {
              id: 'header-cart-fixture',
              show_id: '00000000-0000-4000-8000-00000000c0a7',
              status: 'active',
              expires_at: null,
              created_at: '2026-09-01T00:00:00.000Z',
              entry_cart_items: [{ count: cartCount }],
            },
          ],
        });
      });
      await installExhibitorFixture(page);
      const countRead = page.waitForResponse(response => isCartCount(response.url()));
      await signInAsExhibitor(page, '/exhibitor/entries');
      await countRead;
      const header = page.locator('nav').filter({
        has: page.getByRole('link', { name: 'myK9Show home', exact: true }),
      });
      const cart = page.getByRole('button', { name: 'Entry in progress', exact: true });
      if (cartCount > 0) await expect(cart).toBeVisible();
      else await expect(cart).toBeHidden();

      for (const width of PHONE_WIDTHS) {
        await page.setViewportSize({ width, height: 812 });
        await expect(
          page.getByRole('button', { name: 'Open navigation', exact: true })
        ).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect
          .poll(
            async () => {
              const m = await measureWordmark(page);
              return m.rendered ? m.has - m.needs : 0;
            },
            { message: `signed in @ ${width}, cart ${cartCount}: brand must not be clipped` }
          )
          .toBeGreaterThanOrEqual(0);
        assertBrandWhole(await measureWordmark(page), `signed in @ ${width}, cart ${cartCount}`);
        for (const name of [
          'Open navigation',
          'Search',
          'Message Center',
          'Help',
          'Account menu',
          ...(cartCount > 0 ? ['Entry in progress'] : []),
        ]) {
          // The bell's name grows a count when unread messages exist ("Message Center 3 unread").
          const accessibleName =
            name === 'Message Center'
              ? /^Message Center( \d+\+? unread)?$/
              : name === 'Account menu'
                ? /^Account menu( for [^,]+)?( ?, new changes)?$/
                : name;
          const bounds = await page
            .locator('nav')
            .getByRole('button', { name: accessibleName, exact: true })
            .boundingBox();
          expect(bounds, `${name} must be visible`).not.toBeNull();
          expect(bounds!.width, `${name} touch width`).toBeGreaterThanOrEqual(44);
          expect(bounds!.height, `${name} touch height`).toBeGreaterThanOrEqual(44);
          expect(bounds!.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
          expect(bounds!.x + bounds!.width, `${name} right edge`).toBeLessThanOrEqual(width);
        }
        if (width === 360 && cartCount > 0) {
          await test.info().attach('header-360-with-cart', {
            body: await header.screenshot(),
            contentType: 'image/png',
          });
        }
      }
      await assertHeaderFitsEnlargedText(page, `exhibitor, cart ${cartCount}`, [
        'Open navigation',
        'Message Center',
        'Help',
        'Account menu',
        ...(cartCount > 0 ? ['Entry in progress'] : []),
      ]);
    });
  }

  test('signed in as a secretary — the Actions button must not squeeze the wordmark', async ({
    page,
  }) => {
    await signInAsSecretary(page, SECRETARY_ROUTE);

    const trigger = page.getByTestId('header-actions-trigger');
    // Positive control: without this the whole test passes on a page where the
    // button never rendered, which is exactly how the bug got through.
    await expect(trigger, 'a secretary must get the Actions button from role alone').toBeVisible();

    for (const width of PHONE_WIDTHS) {
      await page.setViewportSize({ width, height: 812 });
      await page.evaluate(() => document.fonts.ready);
      // The header keeps reflowing for about a second after a viewport change:
      // the hamburger appears, the roles resolve and the Actions button
      // takes its final width. Measured before that settles, the wordmark
      // reports its FULL width and the truncation never shows -- on the pre-fix
      // build an unsettled read gave 105/114/114 where the settled one gives
      // 69/84/87. So wait for two agreeing widths and then assert once. Never
      // `expect.poll` toward "it fits": that passes on the first frame, and so
      // passes on the very regression it is there to catch.
      await waitForSettledTriggerWidth(trigger, width);
      assertBrandWhole(await measureWordmark(page), `secretary @ ${width}`);

      const bounds = await trigger.boundingBox();
      expect(bounds, `Actions trigger @ ${width}`).not.toBeNull();
      expect(bounds!.width, `Actions touch width @ ${width}`).toBeGreaterThanOrEqual(44);
      expect(bounds!.height, `Actions touch height @ ${width}`).toBeGreaterThanOrEqual(44);
      expect(bounds!.x, `Actions left edge @ ${width}`).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width, `Actions right edge @ ${width}`).toBeLessThanOrEqual(width);
      // MYK9-1729: the trigger says "Actions" in words at every phone width, so a first-time
      // secretary can tell what the button holds. Read the label span (the trigger's first
      // child), not the whole button: the attention badge is also a child, and its count would
      // join the text whenever the staging show has tools needing attention.
      expect(
        await trigger.locator(':scope > span').first().innerText(),
        `@ ${width}px the trigger must carry the visible word "Actions"`
      ).toBe('Actions');
      expect(
        bounds!.width,
        `@ ${width}px the compact labelled trigger stays slim so the wordmark keeps its room`
      ).toBeLessThanOrEqual(80);

      if (width === 375) {
        await test.info().attach('header-375-secretary-actions', {
          body: await page.locator('nav').first().screenshot(),
          contentType: 'image/png',
        });
      }
    }

    await assertHeaderFitsEnlargedText(page, 'secretary, Actions', [
      'Open navigation',
      'Actions',
      'Message Center',
      'Help',
      'Account menu',
    ]);

    // From `md` up the trigger is the search-field bar (MYK9-2764), so it widens.
    await page.setViewportSize({ width: 1280, height: 900 });
    // Poll the WIDTH: the bar appears when the media query flips.
    await expect
      .poll(async () => (await trigger.boundingBox())?.width ?? 0, {
        message: 'the desktop trigger is wider than the compact phone one',
      })
      .toBeGreaterThan(80);
    await expect(trigger.getByText('search dogs, people, or pick a task')).toBeVisible();
    await expect(
      page.locator('nav').getByRole('button', { name: 'Help', exact: true })
    ).toBeVisible();
    assertWordmarkFits(await measureWordmark(page), 'secretary @ 1280');
    await test.info().attach('header-desktop-secretary-actions', {
      body: await page.locator('nav').first().screenshot(),
      contentType: 'image/png',
    });
  });

  // MYK9-3344: "Show tools" is the widest header label, so it gets its own walk.
  test('on a show page — Show tools stays on screen with enlarged text', async ({ page }) => {
    await installSecretaryFixture(page);
    await signInAsSecretary(page, `/shows/${SECRETARY_FIXTURE_SHOW_ID}`);
    await expect(page.getByTestId('header-actions-trigger')).toContainText('Show tools');
    await assertHeaderFitsEnlargedText(page, 'secretary, Show tools', [
      'Open navigation',
      'Show tools',
      'Message Center',
      'Help',
      'Account menu',
    ]);
  });

  test(`below ${NARROW_WIDTH + 40}px the mark carries the brand instead`, async ({ page }) => {
    await page.setViewportSize({ width: NARROW_WIDTH, height: 812 });
    await page.goto('/sign-in');
    await page.getByTestId('credential-input').waitFor();
    const m = await measureWordmark(page);
    expect(m.rendered, 'wordmark should be hidden, not truncated, below 360px').toBe(false);
    expect(m.markVisible, 'the brand mark must carry the brand where the name is hidden').toBe(
      true
    );
  });

  test('exactly one appearance control at every width', async ({ page }) => {
    await installExhibitorFixture(page);
    await signInAsExhibitor(page, '/exhibitor/entries');
    for (const width of [375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 812 });
      await page.waitForTimeout(300);

      const inHeader = await page.locator('nav [aria-label^="Switch to"]:visible').count();

      await page.getByRole('button', { name: 'Account menu' }).click();
      // Assert the menu actually opened. Counting inside a menu that never
      // rendered returns 0, which is indistinguishable from a missing item.
      await expect(page.getByRole('menuitem', { name: 'Account' })).toBeVisible();
      const inMenu = await page.getByRole('menuitem', { name: /light mode|dark mode/i }).count();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitem', { name: 'Account' })).toBeHidden();

      expect(
        inHeader + inMenu,
        `@ ${width}px: expected exactly one way to change appearance, found ${inHeader} in the header and ${inMenu} in the account menu`
      ).toBe(1);
    }
  });
});
