import { expect, test } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';

/**
 * MYK9-3218 (verifier gap from MYK9-3180): on a 375px phone the /clubs cards
 * rendered "View Club" on top of the location text and cut club names to 6-7
 * characters. Class names cannot see either; only rendered boxes can.
 */
test.use({ viewport: { width: 375, height: 812 } });

test('/clubs cards at 375px: View Club overlaps nothing and names are not cut short', async ({
  page,
}) => {
  await signInAsExhibitor(page, '/clubs');
  await expect(page.getByText(/^Showing (all )?\d+( of \d+)? clubs?\.$/)).toBeVisible({
    timeout: 30_000,
  });

  const actions = page.getByRole('button', { name: 'View Club' });
  await expect(actions.first()).toBeVisible({ timeout: 30_000 });

  const cards = await page.evaluate(() => {
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return Array.from(document.querySelectorAll<HTMLElement>('div.group.relative'))
      .filter(card =>
        Array.from(card.querySelectorAll('button')).some(b => /View Club/.test(b.textContent ?? ''))
      )
      .map(card => {
        const button = Array.from(card.querySelectorAll('button')).find(b =>
          /View Club/.test(b.textContent ?? '')
        )!;
        const buttonBox = button.getBoundingClientRect();
        const title = card.querySelector<HTMLElement>('h3')!;
        const cardBox = card.getBoundingClientRect();
        const texts = Array.from(card.querySelectorAll<HTMLElement>('h3, span'))
          .filter(el => !button.contains(el) && el.textContent?.trim())
          .map(el => ({
            text: el.textContent!.trim(),
            overlaps: overlap(buttonBox, el.getBoundingClientRect()),
          }));
        return {
          name: title.textContent?.trim() ?? '',
          overlapping: texts.filter(t => t.overlaps).map(t => t.text),
          // Cut by width (one-line clip) or by the two-line clamp.
          clipped:
            title.scrollWidth > title.clientWidth + 1 ||
            title.scrollHeight > title.clientHeight + 1,
          titleWidth: title.parentElement!.getBoundingClientRect().width,
          buttonInsideCard:
            buttonBox.right <= cardBox.right + 1 && buttonBox.left >= cardBox.left - 1,
        };
      });
  });

  // Positive control: a pass cannot come from finding no cards.
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) {
    expect(card.overlapping, `"View Club" overlaps text on card "${card.name}"`).toEqual([]);
    expect(card.buttonInsideCard, `button leaves card "${card.name}"`).toBe(true);
    expect(card.clipped, `name cut short on card "${card.name}"`).toBe(false);
    expect(card.titleWidth, `name squeezed on card "${card.name}"`).toBeGreaterThan(150);
  }
  await expectNoHorizontalOverflow(page);
});
