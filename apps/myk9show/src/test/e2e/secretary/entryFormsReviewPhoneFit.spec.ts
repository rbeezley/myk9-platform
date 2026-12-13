import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';

/**
 * MYK9-2979 (verifies MYK9-2962): the open Entry Forms Review form fits a phone. At 375x812 and
 * 390x900 a multi-dog form with a balance due is opened from `?mode=review&attention=pending`,
 * and the page, the form actions ("More payment options" among them) and the dog action menus
 * all stay inside the window, both with the form open and after Back to list.
 *
 * The seeded Heartland form `...070` holds three pending dogs (Ranger, Juniper, Maple) and owes
 * their $90, so it shows Cash / Check / "More payment options" and one actions menu per dog.
 * Read-only: opens the form and its menus, never picks an item. Skips unless the run is the
 * seeded isolated target (MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true).
 */

const REVIEW_PATH = `/shows/${LIVE_SECRETARY_SHOW_ID}/entries?mode=review&attention=pending`;

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(120_000);

const PHONES = [
  { width: 375, height: 812 },
  { width: 390, height: 900 },
];

/** Fails when the element's box is missing or any edge is outside the window. */
async function expectInsideWindow(page: Page, target: Locator, label: string) {
  const box = await target.boundingBox();
  expect(box, `${label} is rendered`).not.toBeNull();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(box!.x, `${label} starts inside the window`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label} ends inside the window`).toBeLessThanOrEqual(width);
}

/** Opens the first queue form that owes money for more than one dog. */
async function openMultiDogFormWithBalance(page: Page): Promise<Locator> {
  const rows = page.getByRole('list', { name: 'Entry form work queue' }).getByRole('listitem');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const count = Math.min(await rows.count(), 12);
  for (let index = 0; index < count; index += 1) {
    await rows.nth(index).locator('button[id^="entry-registration-"]').click();
    const form = page.getByRole('region', { name: /^Entry form for / });
    await expect(form).toBeVisible({ timeout: 20_000 });
    // The payment actions appear once the show list has synced (they need the show's own
    // payment settings), so wait for them: an instant check would skip the right form.
    const owes = await form
      .getByRole('button', { name: 'More payment options' })
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    const dogMenus = await form
      .getByRole('button', { name: /^Actions for .*, all entries$/ })
      .count();
    if (owes && dogMenus >= 2) return form;
    await page.getByRole('button', { name: 'Back to list' }).click();
    await expect(rows.first()).toBeVisible();
  }
  throw new Error('No queue form with a balance due and two or more dogs was found');
}

for (const phone of PHONES) {
  test(`Entry Forms Review fits a ${phone.width}x${phone.height} phone (MYK9-2962)`, async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await signInAsSecretary(page, REVIEW_PATH);
    await expectNoHorizontalOverflow(page, `list at ${phone.width}px`);

    const form = await openMultiDogFormWithBalance(page);
    await expectNoHorizontalOverflow(page, `open form at ${phone.width}px`);
    await expectInsideWindow(page, form, 'the open form');

    const more = form.getByRole('button', { name: 'More payment options' });
    await expectInsideWindow(page, more, '"More payment options"');

    // Every form action: the checklist buttons, and the Back to list button.
    const checklist = form.getByRole('region', { name: 'To finish this form' });
    const buttons = checklist.getByRole('button');
    const buttonCount = await buttons.count();
    expect(buttonCount, 'the checklist has form actions').toBeGreaterThan(0);
    for (let index = 0; index < buttonCount; index += 1) {
      await expectInsideWindow(page, buttons.nth(index), `form action ${index}`);
    }
    await expectInsideWindow(
      page,
      page.getByRole('button', { name: 'Back to list' }),
      'Back to list'
    );

    // Every dog's actions menu, closed and opened.
    const dogMenus = form.getByRole('button', { name: /^Actions for .*, all entries$/ });
    const dogCount = await dogMenus.count();
    expect(dogCount, 'a multi-dog form has one actions menu per dog').toBeGreaterThanOrEqual(2);
    for (let index = 0; index < dogCount; index += 1) {
      const menu = dogMenus.nth(index);
      await menu.scrollIntoViewIfNeeded();
      await expectInsideWindow(page, menu, `dog actions menu ${index}`);
    }
    // Every menu is opened in turn and measured while it is open: the form's own "More actions"
    // menu, each dog's actions menu and "More payment options". A popup that pushes the page
    // sideways or leaves the window fails here, not after it is dismissed.
    const menuTriggers: Array<{ label: string; trigger: Locator }> = [
      {
        label: 'the form "More actions" menu',
        trigger: form.getByRole('button', { name: /^More actions for / }),
      },
      ...Array.from({ length: dogCount }, (_, index) => ({
        label: `dog actions menu ${index}`,
        trigger: dogMenus.nth(index),
      })),
      { label: '"More payment options"', trigger: more },
    ];
    for (const { label, trigger } of menuTriggers) {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const popup = page.getByRole('menu');
      await expect(popup, `${label} opens`).toBeVisible();
      await expectInsideWindow(page, popup, `the open ${label}`);
      await expectNoHorizontalOverflow(page, `${label} open at ${phone.width}px`);
      await page.keyboard.press('Escape');
      await expect(popup, `${label} closes`).toBeHidden();
    }
    await expectNoHorizontalOverflow(page, `open form after the menus at ${phone.width}px`);

    // Back to the list: the page still fits (scrollWidth against clientWidth, on html and body).
    await page.getByRole('button', { name: 'Back to list' }).click();
    await expect(
      page.getByRole('list', { name: 'Entry form work queue' }).getByRole('listitem').first()
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, `list after Back to list at ${phone.width}px`);
  });
}
