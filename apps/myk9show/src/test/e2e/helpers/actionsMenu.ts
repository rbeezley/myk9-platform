/**
 * The header Actions button and the launcher it opens, as a user drives them (MYK9-928,
 * MYK9-2754).
 *
 * Every page-level action (Edit show, Edit trial, Add classes, ...) lives in the one launcher the
 * header's Actions button opens (the same panel as Search and Ctrl K), not in a button on the page.
 * Its rows are `option`s named by their label (plus any second line or badge).
 */

import { expect, type Locator, type Page } from '@playwright/test';

export function actionsTrigger(page: Page): Locator {
  return page.getByTestId('header-actions-trigger');
}

/** Open the launcher from the header Actions button and return it. */
export async function openActionsMenu(page: Page): Promise<Locator> {
  const trigger = actionsTrigger(page);
  await expect(trigger).toBeVisible({ timeout: 15000 });
  await trigger.click();
  const launcher = page.getByTestId('launcher');
  await expect(launcher).toBeVisible();
  await expandFoldedGroups(launcher);
  return launcher;
}

/**
 * On a phone the show's groups start folded (MYK9-3055): open every one, so a row is found by its
 * name whatever the width. A no-op where the groups are already open (desktop, a trial page).
 */
export async function expandFoldedGroups(launcher: Locator): Promise<void> {
  const folded = launcher.locator('button[aria-expanded="false"]');
  for (let count = await folded.count(); count > 0; count = await folded.count()) {
    await folded.first().click();
  }
}

/**
 * Wait for one launcher row to be visible, opening any folded phone group (and any that arrives
 * folded after the show's scope settles) until it is. Use this, not a bare visibility check, for
 * a row outside the first group.
 */
export async function expectLauncherOption(page: Page, name: string | RegExp): Promise<void> {
  await expect(async () => {
    await expandFoldedGroups(page.getByTestId('launcher'));
    await expect(launcherOption(page, name)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

/** Open the launcher and choose one row by its accessible name. */
export async function chooseAction(page: Page, name: string | RegExp): Promise<void> {
  await openActionsMenu(page);
  const item = launcherOption(page, name);
  // Groups can arrive after the sheet opens, folded: open any that did.
  await expect(async () => {
    await expandFoldedGroups(page.getByTestId('launcher'));
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await item.click();
}

/** One launcher row, found by its accessible name (its label plus any second line or badge). */
export function launcherOption(page: Page, name: string | RegExp): Locator {
  return page.getByTestId('launcher').getByRole('option', { name });
}

/**
 * A launcher row outside the Create new group: the page's or show's own action. Create new also
 * registers an "Add entry", so a check on the show's Add entry must not be satisfied by it.
 */
export function launcherPageOption(page: Page, name: string | RegExp): Locator {
  return page
    .getByTestId('launcher')
    .locator('[cmdk-group]')
    .filter({ hasNot: page.locator('[cmdk-group-heading]', { hasText: /^Create new$/ }) })
    .getByRole('option', { name });
}
