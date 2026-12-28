import { expect, test } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';

/**
 * MYK9-3078 (verifies MYK9-3062): the judge-day capacity breakdown on the Waitlist tab fits a
 * 375x812 phone. After a "How full" row picks a judge-day, every card in
 * `judge-day-capacity-breakdown` stays inside the window, no card clips its own text
 * (`scrollWidth <= clientWidth` on the card and on every element inside it), and the page does
 * not pan sideways. Read-only; skips unless the run is the seeded isolated target.
 */

const WAITLIST_PATH = `/shows/${LIVE_SECRETARY_SHOW_ID}/entries?tab=waitlist`;

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(120_000);

test('Waitlist capacity breakdown cards fit a 375x812 phone (MYK9-3078)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signInAsSecretary(page, WAITLIST_PATH);

  await page
    .getByRole('button', { name: /^Show who is waiting for / })
    .first()
    .click({ timeout: 30_000 });
  const breakdown = page.getByTestId('judge-day-capacity-breakdown');
  await expect(breakdown).toBeVisible({ timeout: 20_000 });
  await breakdown.scrollIntoViewIfNeeded();

  const report = await breakdown.evaluate(root => {
    const windowWidth = document.documentElement.clientWidth;
    const grid = root.querySelector('.grid');
    const cards = grid ? Array.from(grid.children) : [];
    const problems: string[] = [];
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
    for (const card of cards) {
      const box = card.getBoundingClientRect();
      if (box.left < 0 || box.right > windowWidth) {
        problems.push(
          `card ${describe(card)} spans ${Math.round(box.left)}-${Math.round(box.right)} of ${windowWidth}`
        );
      }
      for (const el of [card, ...Array.from(card.querySelectorAll('*'))]) {
        const html = el as HTMLElement;
        if (html.scrollWidth > html.clientWidth + 1 && html.clientWidth > 0) {
          problems.push(
            `${describe(el)} clips: scrollWidth ${html.scrollWidth} > clientWidth ${html.clientWidth}`
          );
        }
        const inner = el.getBoundingClientRect();
        if (inner.width > 0 && (inner.right > box.right + 1 || inner.left < box.left - 1)) {
          problems.push(`${describe(el)} sticks out of its card`);
        }
      }
    }
    return { cardCount: cards.length, problems };
  });

  expect(report.cardCount, 'the breakdown shows its stat cards').toBeGreaterThanOrEqual(4);
  expect(report.problems, report.problems.join('\n')).toEqual([]);
  await expectNoHorizontalOverflow(page, 'waitlist capacity breakdown at 375px');
});
