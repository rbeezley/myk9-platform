import { test, expect, type Page } from '@playwright/test';

/**
 * The sign-in front door must not scroll.
 *
 * Adding the Google and Apple buttons pushed the credential field below the
 * fold: at 1440x760 the page overflowed by 73px, so the field you type into
 * was only reachable by scrolling. This asserts rendered GEOMETRY rather than
 * any class or copy, so it fails for whatever reason the card grows again —
 * a taller heading, a third provider, a restored helper line, or (MYK9-853)
 * the password field that now renders beside the credential field from the
 * start.
 *
 * 760px is a 1440x900 laptop window minus browser chrome; 812 is an
 * iPhone-class viewport. Both are the real thing, not the OS window size.
 */
const VIEWPORTS = [
  // 653 is the short-laptop case that exposed the header overlap: the card
  // cleared the fixed header at 760 and 900 but centred 8px UNDER it here, so a
  // single tall viewport is not enough to cover this page's layout.
  { name: 'short laptop', width: 1440, height: 653 },
  { name: 'laptop', width: 1440, height: 760 },
  { name: 'phone', width: 375, height: 812 },
] as const;

/** Make the browser offer the install, so the real banner renders at its real height. */
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt'), {
        prompt: async () => {},
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      })
    );
  });
  await expect(page.getByRole('button', { name: 'Dismiss install banner' })).toBeVisible();
}

test.describe('sign-in fits one screen', () => {
  for (const vp of VIEWPORTS) {
    test(`no scrolling at ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/sign-in', { waitUntil: 'commit', timeout: 60000 });

      const field = page.getByTestId('credential-input');
      await expect(field).toBeVisible({ timeout: 30000 });

      const overflow = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(overflow, 'page overflows the viewport vertically').toBeLessThanOrEqual(0);

      const horizontal = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(horizontal, 'page overflows horizontally').toBeLessThanOrEqual(0);

      // The app header is FIXED, so it never pushes this page down — fitting the
      // viewport and clearing the header are separate properties, and a layout
      // that centres the card can satisfy the first while violating the second.
      const headerGap = await page.evaluate(() => {
        const input = document.querySelector('[data-testid="credential-input"]');
        const card = input?.closest('.bg-card');
        const nav = document.querySelector('nav');
        if (!card || !nav) throw new Error('card or header not found — selector drifted');
        return card.getBoundingClientRect().top - nav.getBoundingClientRect().bottom;
      });
      expect(headerGap, 'card sits under the fixed app header').toBeGreaterThanOrEqual(0);

      // The field, the password field, the submit and both providers must be
      // reachable without scrolling.
      for (const target of [
        field,
        page.getByTestId('password-input'),
        page.getByTestId('sign-in-button'),
        page.getByRole('button', { name: /continue with google/i }),
        page.getByRole('button', { name: /continue with apple/i }),
      ]) {
        const box = await target.boundingBox();
        expect(box, 'control did not render').not.toBeNull();
        expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
      }

      // Touch targets stay at the 44px floor.
      for (const name of [/continue with google/i, /continue with apple/i]) {
        const box = await page.getByRole('button', { name }).boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    });

    test(`no scrolling at ${vp.name} with the PWA install banner`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/sign-in', { waitUntil: 'commit', timeout: 60000 });
      await expect(page.getByTestId('credential-input')).toBeVisible({ timeout: 30000 });

      await offerInstall(page);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(overflow, 'page overflows once the install banner is shown').toBeLessThanOrEqual(0);
    });
  }
});

// A touch phone: finger-sized buttons make the banner taller than on a desktop, and it grows
// again when the screen narrows and its words wrap. Header and page must clear it every time.
test.describe('install banner on a phone', () => {
  // No `isMobile`: Firefox refuses it, and touch alone gives the taller buttons.
  test.use({ viewport: { width: 390, height: 640 }, hasTouch: true });

  test('the header and page stay below the banner as it grows', async ({ page }) => {
    await page.goto('/sign-in', { waitUntil: 'commit', timeout: 60000 });
    await expect(page.getByTestId('credential-input')).toBeVisible({ timeout: 30000 });
    await offerInstall(page);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 640 });
      await expect
        .poll(() => bannerClearance(page), { message: `covered at ${width}px` })
        .toBe(true);
    }
  });
});

/** True when the header starts below the banner and the sign-in card below the header. */
async function bannerClearance(page: Page) {
  return page.evaluate(async () => {
    const strip = document
      .querySelector('[aria-label="Dismiss install banner"]')
      ?.closest('.fixed');
    const nav = document.querySelector('nav');
    const card = document.querySelector('[data-testid="credential-input"]')?.closest('.bg-card');
    if (!strip || !nav || !card) throw new Error('banner, header or card not found');
    // The banner slides in; measured mid-slide it looks short and anything clears it.
    await Promise.all(strip.getAnimations().map(animation => animation.finished));
    window.scrollTo(0, 0);
    const header = nav.getBoundingClientRect();
    return (
      header.top >= strip.getBoundingClientRect().bottom &&
      card.getBoundingClientRect().top >= header.bottom
    );
  });
}
