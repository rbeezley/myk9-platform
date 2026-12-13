import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signInAsJudge, signInAsSecretary } from '../uat/shared/auth';
import { signInAsExhibitor } from '../helpers/testUsers';
import { openActionsMenu, chooseAction } from '../helpers/actionsMenu';

/**
 * MYK9-1227 (docs/plan-sidebar-browse-pane.md, phase 3): one Browse rail item for Shows, Dogs,
 * People and Clubs, opening the list used last, and a tablist above each list. MYK9-1228: Clubs
 * is a list with a detail pane from `lg`. Runs against the shared staging data; it only reads and
 * navigates (Add Club is opened and cancelled, never saved).
 */

const rail = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const browse = (page: Page) => rail(page).getByRole('link', { name: 'Browse' });
const tablist = (page: Page) => page.getByRole('tablist', { name: 'Browse' });
const tab = (page: Page, name: string) => tablist(page).getByRole('tab', { name, exact: true });

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
}

async function expectSelected(page: Page, name: string) {
  await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
  await expect(browse(page)).toHaveAttribute('aria-current', 'page');
}

test.describe('Browse: one rail item and a tablist over the lists', () => {
  test('at 1440 a secretary switches lists by tab and key, Back returns, and Browse remembers', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsSecretary(page, '/secretary/dashboard');

    // One Browse item, labelled, in place of the four; the first time it opens Shows.
    await expect(browse(page)).toHaveText('Browse', { timeout: 20_000 });
    for (const name of ['Shows', 'Dogs', 'People', 'Clubs']) {
      await expect(rail(page).getByRole('link', { name, exact: true })).toHaveCount(0);
    }
    await expect(browse(page)).toHaveAttribute('href', '/shows');
    await browse(page).click();
    await expect(page).toHaveURL(/\/shows$/);

    // With no show open, Find Shows is the full-width page: the tabs sit above it and there is
    // no Shows list pane (the list pane appears only beside an open record, MYK9-1489).
    await expect(tablist(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('region', { name: 'Shows list' })).toHaveCount(0);
    await expect(page.getByPlaceholder('Search shows')).toHaveCount(1);
    await expectSelected(page, 'Shows');
    expect(await tablist(page).getByRole('tab').allTextContents()).toEqual([
      'Shows',
      'Dogs',
      'People',
      'Clubs',
    ]);
    await expectNoSidewaysScroll(page);

    await tab(page, 'Dogs').click();
    // Wide, the Dogs list opens its first dog, so the URL may carry a dog id.
    await expect(page).toHaveURL(/\/dogs(\/[\w-]+)?$/);
    await expectSelected(page, 'Dogs');

    // Arrow keys move along the tabs; the URL follows and focus stays on the tab.
    await tab(page, 'Dogs').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/people$/);
    await expectSelected(page, 'People');
    await expect(tab(page, 'People')).toBeFocused();

    await page.goBack();
    await expect(page).toHaveURL(/\/dogs(\/[\w-]+)?$/);
    await expectSelected(page, 'Dogs');

    // Clubs is a list with a detail pane: a club opens beside the list.
    await tab(page, 'Clubs').click();
    await expect(page).toHaveURL(/\/clubs$/);
    const clubsList = page.getByRole('region', { name: 'Clubs list' });
    await expect(clubsList.getByRole('link').first()).toBeVisible({ timeout: 20_000 });
    await clubsList.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/clubs\/[\w-]+$/);
    await expect(page.getByRole('region', { name: 'Club details' })).toBeVisible();
    await expect(clubsList).toBeVisible();
    await tab(page, 'Clubs').click();
    await expect(page).toHaveURL(/\/clubs$/);
    await expectSelected(page, 'Clubs');
    await expectNoSidewaysScroll(page);

    // Elsewhere, Browse goes back to the list used last.
    await page.goto('/secretary/dashboard');
    await expect(browse(page)).toHaveAttribute('href', '/clubs', { timeout: 20_000 });
    await expect(browse(page)).not.toHaveAttribute('aria-current', 'page');
    await browse(page).click();
    await expect(page).toHaveURL(/\/clubs$/);
  });

  test('at 1440 a club opens beside the Clubs list, which keeps its search, export and Add Club', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsSecretary(page, '/clubs?search=Heartland');

    const clubsList = page.getByRole('region', { name: 'Clubs list' });
    const club = clubsList.getByRole('link', { name: /Heartland Scent Work Club/ });
    await expect(club).toBeVisible({ timeout: 20_000 });
    await club.click();
    await expect(page).toHaveURL(/\/clubs\/[\w-]+\?search=Heartland$/);
    const details = page.getByRole('region', { name: 'Club details' });
    await expect(
      details.getByRole('heading', { name: 'Heartland Scent Work Club' }).first()
    ).toBeVisible({ timeout: 20_000 });
    // The list kept its search: still filtered, still the same box value.
    await expect(clubsList.getByRole('searchbox').or(clubsList.getByRole('textbox'))).toHaveValue(
      'Heartland'
    );
    await expect(club).toHaveAttribute('aria-current', 'page');
    await expectNoSidewaysScroll(page);

    // Export CSV is still in the header Actions menu beside an open club.
    const menu = await openActionsMenu(page);
    await expect(menu.getByRole('option', { name: 'Export CSV' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Add always opens over the list, at every width; Cancel returns to that list.
    await chooseAction(page, /^Add club/);
    const panel = page.getByRole('dialog', { name: /Add Club/ });
    await expect(panel).toBeVisible();
    await expect(page).toHaveURL(/\/clubs$/);
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await expect(panel).toBeHidden();
    await expect(page).toHaveURL(/\/clubs$/);
    await expect(page.getByText('Select a club to see its details')).toBeVisible();
  });

  for (const [path, noun] of [
    ['/dogs', 'Dog'],
    ['/people', 'Person'],
    ['/clubs', 'Club'],
  ] as const) {
    test(`at 1440 ${path}: list and detail chrome, and Add ${noun} in the Actions menu (read-only)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await signInAsSecretary(page, path);
      await expect(page.getByRole('region', { name: /list$/ })).toBeVisible({ timeout: 20_000 });
      // Dogs opens with its own Add Dog beside the title (MYK9-2991); People and Clubs keep the
      // action in the menu only.
      await expect(page.getByRole('button', { name: `Add ${noun}`, exact: true })).toHaveCount(
        noun === 'Dog' ? 1 : 0
      );
      const details = page.getByRole('region', { name: `${noun} details` });
      await expect(details.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
      if (noun === 'Dog') {
        // A populated Dogs list opens its first dog, so the detail pane shows that dog's page.
        await expect(page).toHaveURL(/\/dogs\/[\w-]+/);
      } else {
        await expect(page.locator('h1')).toHaveClass('sr-only');
      }
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      // The list starts directly under the Browse tabs: search top within 40px of the tablist bottom.
      const tabsBottom =
        (await tablist(page).boundingBox())!.y + (await tablist(page).boundingBox())!.height;
      const searchTop = (await page
        .getByRole('region', { name: /list$/ })
        .getByRole('textbox')
        .first()
        .boundingBox())!.y;
      expect(searchTop - tabsBottom).toBeGreaterThanOrEqual(0);
      // Dogs adds its title row with Add Dog above the search (MYK9-2991).
      expect(searchTop - tabsBottom).toBeLessThanOrEqual(noun === 'Dog' ? 100 : 40);
      // No visible h1 on the empty list page (the one h1 is screen-reader only). Dogs has no such
      // page: it opens a dog.
      if (noun !== 'Dog') {
        expect(
          await page
            .locator('h1')
            .evaluateAll(
              nodes =>
                nodes.filter(
                  n => n.getBoundingClientRect().width > 1 && getComputedStyle(n).clip === 'auto'
                ).length
            )
        ).toBe(0);
      }
      // Positive control for the negative menu pin below: Select is a list tool, on the search row.
      if (noun !== 'Club') {
        const select = page
          .getByRole('region', { name: /list$/ })
          .getByRole('button', { name: /Select (dogs|people)/ });
        await expect(select).toBeVisible();
        const selectTop = (await select.boundingBox())!.y;
        const rowTop = (await page
          .getByRole('region', { name: /list$/ })
          .getByRole('textbox')
          .first()
          .boundingBox())!.y;
        expect(Math.abs(selectTop - rowTop)).toBeLessThanOrEqual(8);
      }
      // With a record open, its trail is inside the detail region too.
      await page.getByRole('region', { name: /list$/ }).getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`${path}/[\\w-]+`));
      await expect(details.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await page.goto(path);
      await expect(details.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
      const menu = await openActionsMenu(page);
      await expect(menu.getByRole('option', { name: /^Select/ })).toHaveCount(0);
      await expect(
        menu.getByRole('option', { name: new RegExp(`^Add ${noun}`, 'i') })
      ).toBeVisible();
      await page.keyboard.press('Escape');
    });
  }

  for (const path of ['/dogs', '/people', '/clubs'] as const) {
    test(`at 375 ${path}: the list has no trail and one h1 (sr-only, visible on Dogs); an open record has one trail and one h1 (read-only)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await signInAsSecretary(page, path);
      // A phone's tables have no row links: a row opens its record on a click of its name.
      const firstRow =
        path === '/clubs'
          ? page.getByText('Heartland Scent Work Club').first()
          : page
              .locator(`a[href^="${path}/"]`)
              .or(page.getByRole('row').nth(1).getByRole('cell').nth(1))
              .first();
      await expect(firstRow).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0);
      await expect(page.locator('h1')).toHaveCount(1);
      if (path === '/dogs') {
        // The phone's Dogs list carries a visible title beside Add Dog (MYK9-2991).
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('h1')).not.toHaveClass(/sr-only/);
      } else {
        await expect(page.locator('h1')).toHaveClass('sr-only');
      }
      await firstRow.click();
      await expect(page).toHaveURL(new RegExp(`${path}/[\\w-]+`));
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(1, {
        timeout: 20_000,
      });
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    });
  }

  test('the tablist and its selected tab pass axe', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsSecretary(page, '/people');
    await expectSelected(page, 'People');

    const results = await new AxeBuilder({ page })
      .include('[role="tablist"]')
      .include('nav[aria-label="Main"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('at 1024 the tabs sit above the list and the rail keeps Browse current', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await signInAsSecretary(page, '/dogs');

    await expectSelected(page, 'Dogs');
    await tab(page, 'People').click();
    await expect(page).toHaveURL(/\/people$/);
    await expectSelected(page, 'People');
    await expectNoSidewaysScroll(page);
  });

  test('at 390 the drawer lists the four lists by name and the tabs fit the screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsSecretary(page, '/secretary/dashboard');

    await page.getByRole('button', { name: 'Open navigation' }).click();
    // The drawer's nav, found by its Browse heading (the drawer itself carries no dialog role).
    const drawer = page
      .getByRole('navigation')
      .filter({ has: page.getByRole('heading', { name: 'Browse', exact: true }) });
    for (const name of ['Shows', 'Dogs', 'People', 'Clubs']) {
      await expect(drawer.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await drawer.getByRole('link', { name: 'Clubs', exact: true }).click();
    await expect(page).toHaveURL(/\/clubs$/);
    await expectSelectedTab(page, 'Clubs');
    await expectNoSidewaysScroll(page);

    // Each tab is at least the 44px touch floor and fits without scrolling sideways.
    for (const box of await tablist(page)
      .getByRole('tab')
      .evaluateAll(tabs =>
        tabs.map(element => element.getBoundingClientRect().toJSON() as DOMRect)
      )) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(390);
    }

    // A club opens as its own page, with no tabs (a record, not a list).
    // Cards or table, whichever this device last chose: either way the club's name opens it.
    const firstClub = page
      .getByRole('main')
      .getByText('Heartland Scent Work Club', { exact: true })
      .first();
    await expect(firstClub).toBeVisible({ timeout: 20_000 });
    await firstClub.click();
    await expect(page).toHaveURL(/\/clubs\/[\w-]+$/);
    await expect(tablist(page)).toHaveCount(0);
    // Narrow screens keep the page hop: the club replaces the list.
    await expect(page.getByRole('region', { name: 'Clubs list' })).toHaveCount(0);
    // The show card's 44px Actions button must stay inside the card, not push the page sideways.
    await expect(page.getByRole('button', { name: /^Actions for / }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 375, height: 844 });
    await chooseAction(page, /^Add club/);
    await expect(page).toHaveURL(/\/clubs$/);
    const panel = page.getByRole('dialog', { name: /Add Club/ });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/clubs$/);
  });

  // MYK9-1267 review: beside an open record the list toolbar holds search, Select and the view
  // menu in a ~330-490px pane. The row wraps rather than squeezing search to nothing (read-only).
  for (const width of [1024, 1440]) {
    test(`at ${width} the toolbar beside an open record keeps a usable search box`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const [path, listName] of [
        ['/dogs', 'Dog list'],
        ['/people', 'People list'],
      ] as const) {
        await signInAsSecretary(page, path);
        const list = page.getByRole('region', { name: listName });
        await list.locator(`a[href^="${path}/"]`).first().click();
        await expect(page).toHaveURL(new RegExp(`${path}/[\\w-]+`));
        const search = list.getByRole('textbox').first();
        const select = list.getByRole('button', { name: /Select (dogs|people)/ });
        await expect(select).toBeVisible();
        const [searchBox, selectBox, listBox] = await Promise.all([
          search.boundingBox(),
          select.boundingBox(),
          list.boundingBox(),
        ]);
        expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(180);
        // Nothing spills out of the pane sideways.
        expect((selectBox?.x ?? 0) + (selectBox?.width ?? 0)).toBeLessThanOrEqual(
          (listBox?.x ?? 0) + (listBox?.width ?? 0) + 1
        );
      }
    });
  }

  test('an exhibitor can reach Add Dog through Actions on the Dogs list', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await signInAsExhibitor(page, '/dogs');
    const menu = await openActionsMenu(page);
    await expect(menu.getByRole('option', { name: /^Add dog/ })).toBeVisible();
    await expect(menu.getByRole('option', { name: /^Select/ })).toHaveCount(0);
  });

  test('a judge browses Shows and their own dogs, and never People or Clubs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsJudge(page, '/dogs');

    await expect(tab(page, 'My Dogs')).toHaveAttribute('aria-selected', 'true', {
      timeout: 20_000,
    });
    expect(await tablist(page).getByRole('tab').allTextContents()).toEqual(['Shows', 'My Dogs']);
    await expect(browse(page)).toHaveAttribute('aria-current', 'page');
  });
});

async function expectSelectedTab(page: Page, name: string) {
  await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
}
