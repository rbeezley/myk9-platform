import type { Page } from '@playwright/test';

/**
 * The secretary's class edit: two real status changes through Class Options (MYK9-3343). Every
 * step is the menu a secretary uses, so the writes go through `ringside_update_class` and
 * contend with the scorers on the same class row.
 *
 * Status, not Max Time. The load fixture's scored class is Container Advanced, whose AKC
 * time is fixed by the rulebook, so Set Max Time offers nothing to change there (verified
 * on the isolated stack: the dialog is read-only for it).
 *
 * What the edit does NOT assert: the status the dialog shows afterwards. A class's status is
 * derived on the server as dogs are scored (`refresh_class_scoring_state`), so while the
 * scorers work the same class the displayed value legitimately moves on its own, and neither
 * reading the original nor expecting the chosen value to stick is reliable (agy review of
 * PR 5603). The edit ends on In Progress, the state scoring derives anyway, so it leaves
 * nothing to put back. It proves each write by its menu round trip: the tile is clicked and
 * Class Options comes back.
 */

/** The two single-click statuses used, in order. Neither opens a follow-up time dialog. */
export const CLASS_EDIT_STATUSES = ['Setup', 'In Progress'] as const;

async function openStatusDialog(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /Ringside menu/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /Class Options/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /^Status/ })
    .first()
    .click();
}

/** Picking a status returns to the Class Options menu; wait for its Status tile. */
async function chooseStatus(page: Page, status: string): Promise<void> {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(`^${status}`) })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Status/ })
    .waitFor({
      state: 'visible',
      timeout: 20_000,
    });
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Status/ })
    .click();
}

/** Opens the status dialog and makes the two changes, then closes the menus. */
export async function runClassStatusEdit(page: Page): Promise<void> {
  await openStatusDialog(page);
  for (const status of CLASS_EDIT_STATUSES) {
    await chooseStatus(page, status);
  }
  // Close whatever is stacked (Class Options, and the ringside menu under it) so the next
  // visit starts from the page itself.
  for (let attempt = 0; attempt < 4 && (await page.getByRole('dialog').count()) > 0; attempt++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if ((await page.getByRole('dialog').count()) > 0) {
    throw new Error('A dialog stayed open after the class status edit.');
  }
}
