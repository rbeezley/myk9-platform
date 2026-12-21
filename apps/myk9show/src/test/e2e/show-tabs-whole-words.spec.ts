import { expect, test } from '@playwright/test';
import { installSharedStagingWriteGuard } from './helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';
import { keepBrowserStorage } from './helpers/keptBrowserStorage';

/**
 * The secretary's six show tabs keep every label word whole on a phone and every tab a 44px target
 * (MYK9-3310). At 390px "Finish", "Reports" and "Details" broke mid-word ("Fini/sh"). Only
 * rendered geometry can see this: each word's Range client rects must share one line.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const SIZES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 320, height: 667 },
  // Below 310px six whole-word tabs cannot fit; the strip falls back to shrinking tabs that may
  // break a word, and must never scroll sideways (150% phone zoom, MYK9-643).
  { width: 260, height: 563 },
] as const;
const WHOLE_WORDS_FROM = 310;
const LABELS = ['Show Desk', 'Needs Attention', 'Entry Forms', 'Finish', 'Reports', 'Details'];

for (const size of SIZES) {
  test(`show tabs keep whole words and 44px targets at ${size.width}px (MYK9-3310)`, async ({
    page,
  }) => {
    await installSharedStagingWriteGuard(page);
    await keepBrowserStorage(page);
    await page.setViewportSize(size);
    await signInAsSecretary(page, `/shows/${SHOW_ID}`);
    await page.goto(`/shows/${SHOW_ID}`);
    await expect(page.getByRole('tab').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1500);

    const tabs = await page.getByRole('tab').evaluateAll(els =>
      els.map(el => {
        const rect = el.getBoundingClientRect();
        // The label is the one text node in a leaf span that is not a count.
        const label = [...el.querySelectorAll('span')].find(
          s => s.children.length === 0 && /^[A-Za-z]/.test((s.textContent ?? '').trim())
        );
        const text = label?.firstChild;
        const split: string[] = [];
        if (text && text.nodeType === Node.TEXT_NODE) {
          for (const m of (text.textContent ?? '').matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(text, m.index ?? 0);
            range.setEnd(text, (m.index ?? 0) + m[0].length);
            const lines = new Set([...range.getClientRects()].map(r => Math.round(r.top)));
            if (lines.size > 1) split.push(m[0]);
          }
        }
        return {
          name: (label?.textContent ?? '').trim(),
          width: rect.width,
          height: rect.height,
          right: rect.right,
          split,
        };
      })
    );

    // Positive control: all six destinations rendered, so the word check measured real labels.
    expect(tabs.map(t => t.name)).toEqual(LABELS);
    for (const tab of tabs) {
      if (size.width >= WHOLE_WORDS_FROM) {
        expect(tab.split, `"${tab.name}" must not break mid-word`).toEqual([]);
        expect(tab.width, `"${tab.name}" tab width`).toBeGreaterThanOrEqual(44);
      }
      expect(tab.height, `"${tab.name}" tab height`).toBeGreaterThanOrEqual(44);
      expect(tab.right, `"${tab.name}" stays on screen`).toBeLessThanOrEqual(size.width);
    }
    await expectNoHorizontalOverflow(page, 'secretary show tabs');
  });
}

/**
 * Entry Forms at 390px showed its search placeholder cut to "Search entry for" (MYK9-3247): the
 * field's content box (width less the icon and clear-button padding) was narrower than the text.
 * The width of the placeholder text is measured with a canvas using the input's own font.
 */
test('Entry Forms search placeholder fits its field at 390px (MYK9-3247)', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await keepBrowserStorage(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsSecretary(page, `/shows/${SHOW_ID}`);
  await page.goto(`/shows/${SHOW_ID}`);
  await expect(page.getByRole('tab').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
  await page.getByRole('tab', { name: /Entry Forms/ }).click({ timeout: 30_000 });
  const search = page.getByPlaceholder('Search entry forms');
  await expect(search).toBeVisible({ timeout: 60_000 });

  const fit = await search.evaluate(input => {
    const field = input as HTMLInputElement;
    const style = getComputedStyle(field);
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('no canvas context');
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const content =
      field.getBoundingClientRect().width -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    return {
      placeholder: field.placeholder,
      text: canvas.measureText(field.placeholder).width,
      content,
    };
  });
  expect(
    fit.text,
    `"${fit.placeholder}" needs ${fit.text}px of ${fit.content}px`
  ).toBeLessThanOrEqual(fit.content);
});
