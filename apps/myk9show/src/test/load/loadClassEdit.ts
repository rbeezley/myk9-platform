import type { Page } from '@playwright/test';

/**
 * The secretary's class edit: change a class's status through Class Options, then put it
 * back (MYK9-3343). Every step is the real menu a secretary uses, so the write goes through
 * `ringside_update_class` exactly as a show-day edit does and contends with the scorers on
 * the same class row.
 *
 * Status, not Max Time. The load fixture's scored class is Container Advanced, whose AKC
 * time is fixed by the rulebook, so Set Max Time offers nothing to change there (verified
 * on the isolated stack: the dialog is read-only for it). Status is single-click on every
 * class and reversible, and the first change is checked before the second is made.
 */

/** The single-click statuses: no follow-up time dialog, so the edit is one click each way. */
export const SIMPLE_CLASS_STATUSES = ['No Status', 'Setup', 'In Progress'] as const;
export type SimpleClassStatus = (typeof SIMPLE_CLASS_STATUSES)[number];

/** The status to move to first. Never the current one, so the first click is a real change. */
export function alternateClassStatus(current: SimpleClassStatus): SimpleClassStatus {
  return current === 'In Progress' ? 'Setup' : 'In Progress';
}

export function parseSimpleClassStatus(tileText: string): SimpleClassStatus {
  const label = tileText.trim().split('\n')[0]?.trim() ?? '';
  const match = SIMPLE_CLASS_STATUSES.find(status => status === label);
  if (!match) {
    throw new Error(
      `Class status "${label}" needs a time dialog; the load class edit only restores ${SIMPLE_CLASS_STATUSES.join(', ')}.`
    );
  }
  return match;
}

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

async function currentStatus(page: Page): Promise<SimpleClassStatus> {
  const current = page.getByRole('dialog').locator('button[aria-current="true"]').first();
  await current.waitFor({ state: 'visible', timeout: 20_000 });
  return parseSimpleClassStatus(await current.innerText());
}

/** Picking a status returns to the Class Options menu; wait for its Status tile. */
async function chooseStatus(page: Page, status: SimpleClassStatus): Promise<void> {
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
  // The tile marks the new status once the local write lands; give it a moment, not a guess.
  const deadline = Date.now() + 20_000;
  let now = await currentStatus(page);
  while (now !== status && Date.now() < deadline) {
    await page.waitForTimeout(250);
    now = await currentStatus(page);
  }
  if (now !== status) {
    throw new Error(`Class status did not change to "${status}"; the dialog shows "${now}".`);
  }
}

/**
 * Opens the class page's status dialog, moves the status once, and restores it. Throws if
 * either change does not show; the caller's session runner records that as a failure.
 */
export async function runClassStatusEdit(page: Page): Promise<void> {
  await openStatusDialog(page);
  const original = await currentStatus(page);
  await chooseStatus(page, alternateClassStatus(original));
  await chooseStatus(page, original);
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
