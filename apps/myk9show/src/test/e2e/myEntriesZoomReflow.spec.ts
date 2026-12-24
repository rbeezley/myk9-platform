import { expect, test } from '@playwright/test';
import { openUpcomingShowRows } from './helpers/myShowsRows';
import { signInAsExhibitor } from './helpers/testUsers';
import { expectNoHorizontalScroll } from './shared/horizontalOverflow';

/**
 * MYK9-124 / EUX-2026-07-30-04 — My Shows must reflow, not clip, under browser
 * zoom.
 *
 * RETARGETED for the dog-first redesign (MYK9-482). The order card and its
 * collapsed `.myk9-entries-action-buttons` row are gone; the two rows that
 * now carry wrapping controls are the show header's link row
 * (`.myk9-entries-show-actions`) and the dog card's chip + day-check-in row
 * (`.myk9-entries-dog-card-actions`). Both declare `flex-wrap: wrap`
 * unconditionally, and this spec is the real-browser half of the guard in
 * `src/test/architecture/entryActionsWrapUnconditionally.test.ts`. Nothing has
 * to be expanded any more — the dog-first card has no disclosure.
 *
 * WHAT THIS SPEC IS. A regression guard for the zoom reflow contract, not a
 * reproduction of the original report. Run against `main` at 4465fe1d5 BEFORE
 * any fix, all three zoom levels already passed: the seeded exhibitor renders a
 * single secondary action per card (~158px inside a 672px card), nothing on the
 * page was truncated, and the document never scrolled horizontally. Two of the
 * three reported symptoms — "entry action cut off at the right edge" and
 * "Current Fees clipped" — did not reproduce. See the MYK9-124 PR for the
 * measurements and for what remains open (the dog strip).
 *
 * It is kept because the contract it asserts was genuinely unguarded, and
 * because the CSS hazard behind the original report is real even though this
 * data does not trigger it: every Button carries `whitespace-nowrap`, an
 * show header can render four secondary links, and a container that clips its
 * overflow gives a row that outgrows it no scrollbar, no ellipsis, and no hint
 * the action exists.
 *
 * HOW ZOOM IS EMULATED. By shrinking the CSS-pixel viewport, because that is
 * what a browser does: 125% zoom on a 1440px window leaves the page 1152 CSS px
 * wide at unchanged CSS lengths. Playwright cannot drive the real zoom control,
 * and `Emulation.setPageScaleFactor` is pinch-zoom — it rescales the rendered
 * surface without re-running layout, so it cannot observe a reflow bug at all.
 *
 * Why zoom is the interesting axis: the action rows wrapped only inside
 * `@media (max-width: 768px)`, so 200% zoom (720 CSS px) crossed back into the
 * mobile block and looked correct, while 125–150% sat in an unwrapped band.
 * A breakpoint can never cover zoom — zoom is continuous, breakpoints are not.
 */
const PHYSICAL = { width: 1440, height: 900 } as const;

const ZOOM_LEVELS = [1.25, 1.5, 2] as const;

/**
 * MYK9-809: the desktop-anchored matrix above never gets narrow enough to
 * reproduce a phone. 150% zoom on a 1440px window still leaves 960 CSS px —
 * plenty of room for `.myk9-entries-dog-card-actions` to wrap. 150% zoom on an
 * actual 390px phone leaves only 260 CSS px, where the day-check-in button's
 * label ("Check in for Saturday") was wider than the card itself and forced
 * the whole row to scroll sideways instead of wrapping (2026-09-26 exhibitor
 * walk, E53: `scrollWidth 291` in a 260px viewport).
 */
const PHONE_PHYSICAL = { width: 390, height: 844 } as const;
const PHONE_ZOOM_LEVELS = [1.5] as const;

/**
 * The two rows that carry wrapping controls on the dog-first list. Both are
 * asserted together: a wrap contract that holds for one and not the other is
 * exactly the drift this guard exists to catch.
 */
const ACTION_ROWS = '.myk9-entries-show-actions, .myk9-entries-dog-card-actions';
/** The same two rows, addressing their direct children. */
const ACTION_ROW_CHILDREN = '.myk9-entries-show-actions > *, .myk9-entries-dog-card-actions > *';

const cssViewportFor = (physical: { width: number; height: number }, zoom: number) => ({
  width: Math.round(physical.width / zoom),
  height: Math.round(physical.height / zoom),
});

function registerZoomReflowChecks(
  describeName: string,
  physical: { width: number; height: number },
  zoomLevels: readonly number[]
) {
  test.describe(describeName, () => {
    test.setTimeout(120_000);

    for (const zoom of zoomLevels) {
      const viewport = cssViewportFor(physical, zoom);

      test(`${zoom * 100}% zoom (${viewport.width}x${viewport.height} CSS px)`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize(viewport);

        await signInAsExhibitor(page, '/exhibitor/entries');
        await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
          timeout: 15_000,
        });
        await openUpcomingShowRows(page);

        // Every control is in the open on the dog-first card, so there is
        // nothing to expand — but the spec must still prove it found some.
        await expect(page.locator(ACTION_ROWS).first()).toBeVisible();

        // Full dog cards now render only for a show on today (MYK9-3433 step 4b: an upcoming row
        // opens to one line per dog). The seed's show-day fixture always runs today (seed-demo.sql
        // section 19), so the cards measured here are today's; the upcoming lines are covered by the
        // document-overflow check below.
        const cards = page.locator('.myk9-entries-dog-card');
        expect(
          await cards.count(),
          'seeded exhibitor must have at least one dog card, or this spec proves nothing'
        ).toBeGreaterThan(0);

        // 1. No two-dimensional hunting: the document must not scroll sideways.
        //    This asserts the PAGE stays one-dimensional, not that no element
        //    anywhere scrolls.
        const documentOverflow = await page.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        );
        expect(documentOverflow, `${zoom * 100}%: document scrolls horizontally`).toBe(0);

        // 2. A control whose box escapes its dog card is laid out but reads as
        //    broken (and is clipped outright by any ancestor that hides
        //    overflow), so compare geometry rather than trusting visibility —
        //    `toBeVisible()` would not catch this.
        const clipped = await page.evaluate(() => {
          const escapes: string[] = [];
          for (const card of document.querySelectorAll('.myk9-entries-dog-card')) {
            const cardBox = card.getBoundingClientRect();
            for (const row of card.querySelectorAll('.myk9-entries-dog-card-actions')) {
              for (const button of row.children) {
                const box = button.getBoundingClientRect();
                // 1px tolerance absorbs sub-pixel layout rounding.
                if (box.right > cardBox.right + 1 || box.left < cardBox.left - 1) {
                  escapes.push(
                    `${(button.textContent || '').trim().slice(0, 40)} ` +
                      `(button ${Math.round(box.left)}–${Math.round(box.right)} vs ` +
                      `card ${Math.round(cardBox.left)}–${Math.round(cardBox.right)})`
                  );
                }
              }
            }
          }
          return escapes;
        });
        expect(clipped, `${zoom * 100}%: action buttons clipped by their card`).toEqual([]);

        // 3. Action rows wrap rather than overflow their own box.
        const rowOverflow = await page.evaluate(
          selector =>
            Array.from(document.querySelectorAll(selector))
              .map(row => Math.max(0, row.scrollWidth - row.clientWidth))
              .filter(overflow => overflow > 1),
          ACTION_ROWS
        );
        expect(rowOverflow, `${zoom * 100}%: action row overflows its own box`).toEqual([]);

        // 4. The rows must actually be wrapping. This is the one assertion that
        //    fails on the unfixed tree regardless of how many buttons the seed
        //    data happens to render, so it is what makes this spec a real guard
        //    rather than a description of the current seed.
        const wrapModes = await page.evaluate(
          selector => [
            ...new Set(
              Array.from(document.querySelectorAll(selector)).map(
                row => getComputedStyle(row).flexWrap
              )
            ),
          ],
          ACTION_ROWS
        );
        expect(wrapModes, `${zoom * 100}%: action rows are not set to wrap`).toEqual(['wrap']);

        // 5. Money stays readable: a show's item in Needs your attention (MYK9-2030,
        //    MYK9-3294), when the demo exhibitor owes anything, paints its amount and
        //    its Finish paying link (MYK9-2734) without truncating either.
        //    Both are read from the same item, so a page-wide match elsewhere
        //    cannot stand in for that show's own amount.
        const payLink = page
          .getByTestId('needs-attention')
          .getByRole('link', { name: /^Finish paying/ });
        const strip = page
          .getByTestId('attention-payment')
          .filter({ has: page.getByRole('link', { name: /^Finish paying/ }) })
          .first();
        const moneyChecks = [
          ['Finish paying link', strip.getByRole('link', { name: /^Finish paying/ })],
          ['amount owed', strip.getByText(/\$[\d,]+\.\d{2} in entry fees due/)],
        ] as const;
        const owes = (await payLink.count()) > 0;
        for (const [label, locator] of moneyChecks) {
          if (!owes) continue;
          const box = await locator.first().evaluate(element => {
            const rect = element.getBoundingClientRect();
            return {
              painted: rect.width > 0 && rect.height > 0,
              truncated: element.scrollWidth > element.clientWidth + 1,
            };
          });
          expect(box.painted, `${zoom * 100}%: ${label} has no painted box`).toBe(true);
          expect(box.truncated, `${zoom * 100}%: ${label} truncates its text`).toBe(false);
        }

        // 6. "Add Dog" must be on screen without scrolling the dog rail
        //    (MYK9-124). It used to be the rail's last child, so with 3+ dogs at
        //    this zoom it sat past the right edge behind a `hide-scrollbar`
        //    container — reachable only by a scroll gesture with no scrollbar to
        //    suggest it. `toBeVisible()` does NOT catch that: an element scrolled
        //    outside an overflow container is still "visible" to Playwright.
        //    Compare geometry against the viewport instead.
        const addDog = page.getByRole('button', { name: /add dog/i });
        if ((await addDog.count()) > 0) {
          const onScreen = await addDog.first().evaluate(element => {
            const box = element.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.height > 0 &&
              box.left >= -1 &&
              box.right <= window.innerWidth + 1
            );
          });
          expect(onScreen, `${zoom * 100}%: "Add Dog" is not on screen`).toBe(true);
        }

        // 7. Keyboard focus stays visible — a wrapped control that lands outside
        //    the viewport would still be reachable but not findable.
        const firstButton = page.locator(ACTION_ROW_CHILDREN).first();
        await firstButton.focus();
        await expect(firstButton).toBeFocused();
        const focusInView = await firstButton.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.right <= window.innerWidth + 1 && box.left >= -1;
        });
        expect(focusInView, `${zoom * 100}%: focused action sits outside the viewport`).toBe(true);

        await page.screenshot({
          path: testInfo.outputPath(`my-entries-zoom-${zoom * 100}.png`),
          fullPage: true,
        });
      });
    }
  });
}

registerZoomReflowChecks('My Shows reflows under browser zoom', PHYSICAL, ZOOM_LEVELS);
registerZoomReflowChecks(
  'My Shows reflows under browser zoom on a phone',
  PHONE_PHYSICAL,
  PHONE_ZOOM_LEVELS
);

/**
 * MYK9-3294: the owner's acceptance walk (2026-12-22) set the root text size to 150% on a
 * 320x568 phone, which is not the same as zoom: the CSS viewport stays 320 px while every rem
 * grows. The "Finish paying" button in Needs your attention kept its one-line width and pushed
 * the page 21 px sideways.
 */
test.describe('My Shows reflows with 150% text on a 320 px phone', () => {
  test.setTimeout(120_000);

  test('320x568 at 150% root text size', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signInAsExhibitor(page, '/exhibitor/entries');
    await page.goto('/exhibitor/entries', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await openUpcomingShowRows(page);
    await expect(page.locator('.myk9-entries-dog-card').first()).toBeVisible();
    // The control that overflowed must be on the page, or this case proves nothing: the seeded
    // demo exhibitor owes entry fees, so Needs your attention shows Finish paying.
    const payLink = page
      .getByTestId('attention-payment')
      .getByRole('link', { name: /^Finish paying/ })
      .first();
    await expect(payLink).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '150%';
    });
    // The fix is that the button wraps inside its item, not that it vanished.
    await expect(payLink).toBeVisible();
    await expectNoHorizontalScroll(page, '320 px at 150% text');
  });
});
