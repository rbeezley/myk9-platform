import { expect, test, type Locator, type Page } from '@playwright/test';
import { disposableClass, registerDisposableProofHooks } from './disposableClass';
import { evidence, isolatedClient, judgeRow, rolePage, screenshot } from './showDayProof.helpers';

/**
 * MYK9-3034: the typed-time rows of a scoresheet at the phone widths that matter (360, 390,
 * 430 px), for a two-area class (labelled "Area 1" / "Area 2" rows, MYK9-2714, MYK9-3002) and a
 * one-area class (unlabelled row). Geometry is measured in real Chromium against the real build,
 * because jsdom has no layout (ManualTimeField.test.tsx pins only behaviour).
 */
registerDisposableProofHooks();

const WIDTHS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
] as const;
const TIME = '0:03.28';
const MIN_TAP = 43.5; // 44 px rounds to 43.99997 in layout

async function openScoresheet(page: Page) {
  const card = judgeRow(page, 'Willow');
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByRole('heading', { name: 'Willow', exact: true }).click();
  await expect(page.getByTestId('scoresheet-action-bar')).toBeVisible({ timeout: 60_000 });
}

const timeFields = (page: Page) => page.getByRole('textbox', { name: /time$/i });

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('Element has no box');
  return b;
}

/** The typed text fits inside the input's content box, clear of the padding the × button sits in. */
async function textFits(input: Locator) {
  return input.evaluate(el => {
    const field = el as HTMLInputElement;
    const style = getComputedStyle(field);
    // Measure the real text in a span with the field's own font, not a canvas guess.
    const probe = document.createElement('span');
    probe.textContent = field.value;
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${style.font};letter-spacing:${style.letterSpacing}`;
    document.body.appendChild(probe);
    const textWidth = probe.getBoundingClientRect().width;
    probe.remove();
    // Width left for text: the layout border box (offsetWidth ignores the focused input's
    // scale transform) less borders and padding.
    const content =
      field.offsetWidth -
      parseFloat(style.borderLeftWidth) -
      parseFloat(style.borderRightWidth) -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    return {
      value: field.value,
      textWidth,
      content,
      clientWidth: field.clientWidth,
      paddingLeft: parseFloat(style.paddingLeft),
      paddingRight: parseFloat(style.paddingRight),
      font: style.font,
      chain: Array.from({ length: 5 }, (_, n) => {
        let node: HTMLElement | null = field;
        for (let k = 0; k <= n; k += 1) node = node?.parentElement ?? null;
        if (!node) return null;
        const cs = getComputedStyle(node);
        return {
          cls: node.className.slice(0, 60),
          width: Math.round(node.getBoundingClientRect().width),
          minWidth: cs.minWidth,
          display: cs.display,
        };
      }),
    };
  });
}

for (const viewport of WIDTHS) {
  test(`Two-area scoresheet times read well at ${viewport.width} px (MYK9-3034)`, async ({
    browser,
  }, info) => {
    const client = isolatedClient();
    const f = await disposableClass(client, 1, 'Interior', 2);
    const judge = await rolePage(
      browser,
      'JUDGE',
      `/at-show/${f.showId}/class/${f.classId}`,
      viewport
    );
    const page = judge.page;
    await openScoresheet(page);

    const fields = timeFields(page);
    await expect(fields).toHaveCount(2);
    await expect(page.getByText('Area 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Area 2', { exact: true })).toBeVisible();

    const fits: unknown[] = [];
    for (let i = 0; i < 2; i += 1) {
      const input = fields.nth(i);
      await input.fill(TIME);
      await expect(input).toHaveValue(TIME);
      const fit = await textFits(input);
      fits.push(fit);
      expect(
        fit.textWidth,
        `Area ${i + 1} time is clipped at ${viewport.width}px: ${JSON.stringify(fit)}`
      ).toBeLessThanOrEqual(fit.content);
      expect((await box(input)).height).toBeGreaterThanOrEqual(MIN_TAP);

      // Label and Max sit on the line above the input below sm (two-line layout). A few pixels of
      // slack cover the focused input's 1.02 scale; one line would overlap by about 40 px.
      const label = page.getByText(`Area ${i + 1}`, { exact: true });
      expect((await box(label)).y + (await box(label)).height).toBeLessThanOrEqual(
        (await box(input)).y + 4
      );

      const clear = page.getByRole('button', { name: `Clear Area ${i + 1} time` });
      await expect(clear).toBeVisible();
      // Each area's button names its area for screen readers and voice control (MYK9-3599).
      await expect(
        page.getByRole('button', { name: `Use max time for Area ${i + 1}` })
      ).toBeVisible();
    }

    const useMaxButtons = page.getByRole('button', { name: 'Use max time' });
    await expect(useMaxButtons).toHaveCount(2);
    for (const useMax of await useMaxButtons.all()) {
      expect((await box(useMax)).height).toBeGreaterThanOrEqual(MIN_TAP);
    }

    // Tab follows the visual order: Area 1 input, its Clear, then onward to Area 2.
    await fields.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Clear Area 1 time' })).toBeFocused();
    const size = await page.evaluate(() => ({
      viewport: window.innerWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(size.content, 'the page scrolls sideways').toBeLessThanOrEqual(size.viewport);

    await screenshot(page, info, `two-area-${viewport.width}`);
    await evidence(info, `two-area-${viewport.width}`, { viewport, fits });
    expect(judge.nonLocalSocketUrls).toEqual([]);
  });
}

for (const viewport of WIDTHS) {
  test(`One-area scoresheet time is not clipped at ${viewport.width} px (MYK9-3034)`, async ({
    browser,
  }, info) => {
    const client = isolatedClient();
    const f = await disposableClass(client, 1);
    const judge = await rolePage(
      browser,
      'JUDGE',
      `/at-show/${f.showId}/class/${f.classId}`,
      viewport
    );
    const page = judge.page;
    await openScoresheet(page);

    const input = timeFields(page).first();
    await input.fill(TIME);
    await expect(input).toHaveValue(TIME);
    const fit = await textFits(input);
    expect(
      fit.textWidth,
      `The time is clipped at ${viewport.width}px: ${JSON.stringify(fit)}`
    ).toBeLessThanOrEqual(fit.content);
    expect((await box(input)).height).toBeGreaterThanOrEqual(MIN_TAP);
    const useMax = page.getByRole('button', { name: 'Use max time' });
    await expect(useMax).toHaveCount(1);
    expect((await box(useMax)).height).toBeGreaterThanOrEqual(MIN_TAP);
    await screenshot(page, info, `one-area-${viewport.width}`);
    await evidence(info, `one-area-${viewport.width}`, { viewport, fit });
    expect(judge.nonLocalSocketUrls).toEqual([]);
  });
}
