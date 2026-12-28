import { expect, type Browser, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { openAllShowRows } from '../helpers/myShowsRows';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';
import { chipById, clickClearOfStickyChrome } from '../registration/wizardChips';
import { DOGS, FULL_CLASS_ID, rowFor, SHOW_ID } from './waitlistJourneyFixture';

/**
 * Browser steps the wait-list journeys share (MYK9-971): the exhibitor's join through the wizard
 * and cart, the secretary's Offer Spot, and reading an offer card on My Shows.
 */

const CLASS_LABEL = /Handler Discrimination/;

export async function signedInPage(
  browser: Browser,
  signIn: (page: Page, returnTo: string) => Promise<unknown>,
  returnTo: string
): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
  await signIn(page, returnTo);
  return page;
}

export function offerCard(page: Page, dogName: string) {
  return page.getByRole('region', { name: `Waitlist offer for ${dogName}` });
}

/** MYK9-3294: an open offer's Decline sits beside Review price and pay in Needs your attention. */
export function offerDeclineButton(page: Page, dogName: string) {
  return page
    .getByTestId('needs-attention')
    .getByRole('button', { name: new RegExp(`^Decline the spot for ${dogName}, `) });
}

/** MYK9-3294: an open offer's one "Review price and pay" button is in Needs your attention. */
export function offerPayButton(page: Page, dogName: string) {
  return page
    .getByTestId('needs-attention')
    .getByRole('button', { name: new RegExp(`^Review price and pay for ${dogName}, `) });
}

/**
 * My Shows reads the wait list on load; reload until the server's change shows. The list holds
 * only waiting and offered rows, so a closed offer is opened the way its notification links to it
 * (`?waitlistOffer=<id>`), which is the only place the app explains a terminal state.
 */
export async function expectOnMyShows(
  page: Page,
  dogName: string,
  text: RegExp | string,
  focusedOfferId?: string
) {
  const url = focusedOfferId
    ? `/exhibitor/entries?waitlistOffer=${focusedOfferId}`
    : '/exhibitor/entries';
  await expect(async () => {
    await page.goto(url);
    // A place sits in its show's row (MYK9-3433 step 5); a link opens that row, a plain visit
    // may leave it closed. The places arrive on their own read, so open the rows inside the retry.
    if (!focusedOfferId) {
      await expect(page.getByTestId('entries-filter-section')).toBeVisible({ timeout: 10_000 });
      await expect(async () => {
        await openAllShowRows(page);
        await expect(offerCard(page, dogName)).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
    }
    await expect(offerCard(page, dogName)).toContainText(text, { timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
}

/** The exhibitor (already on the show's register page) puts Willow on the full class's wait list. */
export async function joinFullClassAsWillow(exhibitor: Page, admin: SupabaseClient) {
  await expect(exhibitor.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
    timeout: 20_000,
  });
  await exhibitor.getByRole('checkbox', { name: /^Select Willow$/ }).click();
  await exhibitor.getByRole('button', { name: /^Next$/ }).click();

  await expect(exhibitor.getByRole('heading', { name: /^Classes for / })).toBeVisible({
    timeout: 15_000,
  });
  const card = exhibitor.locator('.myk9-element-card').filter({ hasText: CLASS_LABEL });
  await expect(card.getByText('Full: join waitlist')).toBeVisible({ timeout: 15_000 });
  const chip = chipById(exhibitor, `chip-${FULL_CLASS_ID}`);
  await expect(chip).toBeEnabled();
  await clickClearOfStickyChrome(exhibitor, chip);
  await expect(exhibitor.getByRole('button', { name: /^Next$/ })).toBeEnabled({
    timeout: 10_000,
  });
  await exhibitor.getByRole('button', { name: /^Next$/ }).click();

  await expect(exhibitor.getByRole('heading', { name: 'Payment Information' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(exhibitor.getByText(/joining a waitlist is free/)).toBeVisible({
    timeout: 15_000,
  });
  // MYK9-2685: a waitlist-only selection is asked for no payment method.
  await expect(exhibitor.getByRole('button', { name: /^Credit\/Debit Card/i })).toHaveCount(0);
  await exhibitor.getByText(/I have read and agree to the .* entry agreement/i).click();
  // MYK9-2673: nothing is due, so the commit says what happens. MYK9-2685: with no method
  // chosen, the cart's checkout files the request through add_to_waitlist (no Stripe) and goes
  // straight to the success page.
  await exhibitor.getByRole('button', { name: /^Join waitlist$/ }).click();
  await expect(exhibitor).toHaveURL(/\/checkout\/success\?waitlist=1/, { timeout: 20_000 });

  const willow = await rowFor(admin, DOGS.willow);
  expect(willow).toMatchObject({ status: 'waiting', joined_via: 'online', position: 1 });
}

/** The secretary offers the open spot to the dog at the head of the line, from the Waitlist tab. */
export async function offerSpotAsSecretary(browser: Browser, dogName: string) {
  const secretary = await signedInPage(
    browser,
    signInAsSecretary,
    `/shows/${SHOW_ID}/entries?tab=waitlist`
  );
  const row = secretary.getByRole('listitem').filter({ hasText: dogName });
  const name = `Offer spot to ${dogName}`;
  // The next dog in line has a button on its row; otherwise the offer is in the row's menu.
  const button = row.getByRole('button', { name });
  const menuItem = secretary.getByRole('menuitem', { name });
  await expect(async () => {
    await secretary.reload();
    const more = row.getByRole('button', { name: `More for ${dogName}` });
    await expect(more).toBeVisible({ timeout: 10_000 });
    if (!(await button.isVisible())) await more.click();
    await expect(button.or(menuItem)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await button.or(menuItem).click();
  // WaitlistActionDialog is an AlertDialog: role alertdialog, named by its title.
  const dialog = secretary.getByRole('alertdialog', { name: 'Offer Spot?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Offer Spot', exact: true }).click();
  await expect(secretary.getByTestId('waitlist-offered-group')).toContainText(dogName, {
    timeout: 20_000,
  });
  await secretary.context().close();
}
