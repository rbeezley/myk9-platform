import { expect, type Locator, type Page } from '@playwright/test';
import { currentMonthWizardDates } from './wizardDates';

/**
 * Reaching the Add Show wizard's later steps through its own UI (MYK9-3047 split the old
 * Step 1 into Basics, Entries and Officials). CI runs these specs against a built preview, so a
 * spec cannot reach into the store; it walks the steps the way a secretary does.
 */

/** Click a step on the progress rail. Its accessible name is the step's label, on any width. */
export async function openWizardStep(page: Page, label: string): Promise<void> {
  await page
    .getByTestId('wizard-step-list')
    .getByRole('button', { name: new RegExp(`^${label}\\b`) })
    .click();
}

/** A new show opens on "How do you want to start?" (MYK9-3040); go on to Basics with it blank. */
export async function startBlankShow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start with a blank show' }).click({ timeout: 30000 });
  await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible({ timeout: 15000 });
}

/** Clone the first previous show, pick this month's show dates and press Next to Entries. */
export async function cloneAndOpenEntries(page: Page) {
  const sourceName = await selectFirstShowToClone(page);
  const dates = currentMonthWizardDates();
  await selectRange(page, page.getByRole('button', { name: /Show Dates/i }), {
    start: dates.show.start.pick,
    end: dates.show.end.pick,
  });
  const showRange = new RegExp(`${dates.show.start.display}.*${dates.show.end.display}`, 'i');
  await expect(page.locator('#show-dates')).toContainText(showRange);
  await page.getByRole('button', { name: /^Next$/ }).click();
  await expect(page.getByRole('heading', { name: 'Entry dates and fees' })).toBeVisible();
  return { sourceName, dates, showRange };
}

/** From Entries: pick this month's entry period and press Next to Officials. */
export async function pickEntryPeriodAndOpenOfficials(page: Page): Promise<void> {
  const dates = currentMonthWizardDates();
  await selectRange(page, page.getByRole('button', { name: /Entry Period/i }), {
    start: dates.entry.start.pick,
    end: dates.entry.end.pick,
  });
  await page.getByRole('button', { name: /^Next$/ }).click();
  await expect(page.getByRole('heading', { name: 'Show officials' })).toBeVisible();
}

export async function selectFirstShowToClone(page: Page) {
  const cloneTrigger = page.getByRole('button', { name: 'Select an existing show to clone' });
  await expect(cloneTrigger).toBeVisible({ timeout: 15000 });
  await cloneTrigger.click();

  const search = page.getByPlaceholder('Search shows...');
  await expect(search).toBeVisible();

  const cloneDialog = page.getByRole('dialog').filter({ has: search });
  await expect(cloneDialog).toBeVisible();

  const firstShow = cloneDialog.getByRole('button').first();
  await expect(firstShow).toBeVisible();
  const sourceName = (await firstShow.locator('span').first().textContent())?.trim();
  expect(sourceName).toBeTruthy();
  await firstShow.click();
  await expect(search).not.toBeVisible();

  return sourceName!;
}

export async function selectRange(
  page: Page,
  trigger: Locator,
  dates: { start: RegExp; end: RegExp }
) {
  await trigger.click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('grid') });
  await expect(dialog).toBeVisible();
  await clickCalendarDay(dialog, dates.start);
  await clickCalendarDay(dialog, dates.end);
  const done = dialog.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();
  // The Base UI popover can briefly reposition after range selection; DOM click
  // keeps this helper from failing on Playwright-only actionability jitter.
  await done.evaluate((button: HTMLButtonElement) => button.click());
  await expect(dialog).not.toBeVisible();
}

async function clickCalendarDay(dialog: Locator, name: RegExp) {
  const day = dialog.getByRole('button', { name }).first();
  await expect(day).toBeVisible();
  await day.click();
}
