/**
 * The header Actions button and the launcher it opens, as a user drives them (MYK9-928,
 * MYK9-2754).
 *
 * Every page-level action (Edit show, Edit trial, Add classes, ...) lives in the one launcher the
 * header's Actions button opens (the same panel as Search and Ctrl K), not in a button on the page.
 * Its rows are `option`s named by their label (plus any second line or badge), and each keeps its
 * `launcher-action-<id>` test id.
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
  return launcher;
}

/** Open the launcher and choose one row by its accessible name. */
export async function chooseAction(page: Page, name: string | RegExp): Promise<void> {
  const launcher = await openActionsMenu(page);
  const item = launcher.getByRole('option', { name });
  await expect(item).toBeVisible();
  await item.click();
}

/**
 * Open the launcher and activate one action row. Callers pass `page.getByTestId('launcher-action-<id>')`
 * so the testid audit sees the id (scripts/qa/e2e-testid-audit.allowlist).
 */
export async function chooseActionRow(page: Page, row: Locator): Promise<void> {
  await openActionsMenu(page);
  await expect(row).toBeVisible();
  await row.click();
}
