import { expect, test, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { chooseAction, expectLauncherOption, openActionsMenu } from '../helpers/actionsMenu';

async function openFirstShowFromBrowse(page: Page): Promise<string> {
  await page.goto('/shows', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Shows', level: 1 })).toBeVisible({
    timeout: 15000,
  });

  await page.getByRole('tab', { name: /^Browse All/ }).click();

  const firstShowLink = page.locator('a[href^="/shows/"]').first();
  await expect(
    firstShowLink,
    'Expected at least one seeded public show with a /shows/:id link in Browse All.'
  ).toBeVisible({ timeout: 15000 });
  const href = (await firstShowLink.getAttribute('href')) ?? '';
  expect(href).toMatch(/^\/shows\/[a-f0-9-]{36}(?:\/setup)?$/);

  await firstShowLink.click();
  await expect(page).toHaveURL(/\/shows\/[a-f0-9-]{36}(?:\/setup)?$/);

  const showId = page.url().match(/\/shows\/([a-f0-9-]{36})(?:\/setup)?$/)?.[1];
  expect(showId).toBeTruthy();
  return showId!;
}

test.describe('Show management workflow', () => {
  test('public browse redirects to the current Shows page', async ({ page }) => {
    await page.goto('/shows/browse', { waitUntil: 'domcontentloaded' });

    await expect(page).toHaveURL(/\/shows$/);
    await expect(page.getByRole('heading', { name: 'Shows', level: 1 })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('textbox', { name: /Search shows/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Browse All/ })).toBeVisible();
  });

  test('secretary can reach the canonical show wizard from the browse page', async ({ page }) => {
    await signInAsSecretary(page, '/shows');

    // The launcher the header Actions button opens carries Add show (MYK9-1490, MYK9-2754).
    await page.getByRole('button', { name: /^actions and search$/i }).click({ timeout: 15000 });
    await Promise.all([
      page.waitForURL(/\/secretary\/create-show\/wizard/),
      page
        .getByTestId('launcher')
        .getByRole('option', { name: /^Add show/ })
        .click(),
    ]);

    await expect(page.getByRole('heading', { name: 'Add Show', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible();
    // The shared required marker reads "(required)" to assistive tech (MYK9-931), so assert
    // the field is labelled AND required, not a literal "Show Name *" text node.
    await expect(page.getByLabel(/^Show Name[\s*]*\(required\)/)).toBeVisible();
    await expect(page.getByLabel(/^Show Dates[\s*]*\(required\)/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Next$/ })).toBeDisabled();
  });

  test('secretary show detail exposes current management tabs and actions', async ({ page }) => {
    await signInAsSecretary(page, '/shows');
    const showId = await openFirstShowFromBrowse(page);

    // The show header's `...` overflow menu is deleted (MYK9-630). The one
    // actions surface is the app header's Actions button, which is icon-only
    // below `sm` and keeps its accessible name there.
    await expect(page.getByRole('button', { name: 'More show actions' })).toHaveCount(0);
    await expect(page.getByTestId('header-actions-trigger')).toBeVisible({ timeout: 15000 });
    const launcher = await openActionsMenu(page);
    // "Edit show" is also a row of the menu's Show setup group (MYK9-3055).
    // "Open Entry Forms" is not a row either: the Entry Forms tab is always on the page (MYK9-1727).
    await expectLauncherOption(page, /^Edit show/);
    await expect(launcher.getByRole('option', { name: 'Open Entry Forms' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(launcher).toBeHidden();

    // MYK9-3656: one visible button in the show header opens the editor.
    await page.getByRole('button', { name: 'Edit show', exact: true }).click();
    const editor = page.getByRole('dialog');
    await expect(editor.getByRole('region', { name: 'Basic Info' })).toBeVisible();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toBeHidden();

    // MYK9-630 phase 2: the five standalone page links above the tab strip are
    // deleted -- every one of those pages IS a tab now, and the tabs are the
    // only horizontal row on the page.
    for (const label of ['Show Desk', 'Entry Management', 'Reports', 'Submit Results']) {
      await expect(page.getByRole('link', { name: label, exact: true })).toHaveCount(0);
    }

    const tabs = page.getByRole('tab');
    // MYK9-957, MYK9-1683: five tabs; Setup and Show Day folded into Show Desk, Details last.
    await expect(tabs).toHaveCount(5);
    await expect(tabs).toHaveText([
      /^Show Desk/,
      /^Entry Forms/,
      /^Results/,
      /^Reports/,
      /^Details/,
    ]);

    // Each tab is a real page: selecting one changes the URL.
    await page.getByRole('tab', { name: /^Entry Forms/ }).click();
    await expect(page).toHaveURL(new RegExp(`/shows/${showId}/entries`));
  });

  test('secretary trial and class add actions route to the incremental wizard modes', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/shows');
    const showId = await openFirstShowFromBrowse(page);

    // MYK9-928: both add actions are items of the header Actions menu, not Setup toolbar buttons.
    await page.goto(`/shows/${showId}?tab=trials`, { waitUntil: 'domcontentloaded' });
    await Promise.all([
      page.waitForURL(
        new RegExp(`/secretary/create-show/wizard\\?showId=${showId}&mode=add-trials`)
      ),
      chooseAction(page, /^Add trial/),
    ]);
    await expect(page.getByRole('heading', { name: 'Add Trials', level: 2 })).toBeVisible();

    await page.goto(`/shows/${showId}?tab=classes`, { waitUntil: 'domcontentloaded' });
    await Promise.all([
      page.waitForURL(
        new RegExp(`/secretary/create-show/wizard\\?showId=${showId}&mode=add-classes`)
      ),
      chooseAction(page, 'Add classes'),
    ]);
    await expect(page.getByRole('heading', { name: /Classes \(\d+\)/ })).toBeVisible();
  });
});
