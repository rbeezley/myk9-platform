import { expect, type Browser, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { signInAsSecretary } from '../helpers/testUsers';
import { chipById, clickClearOfStickyChrome } from '../registration/wizardChips';
import {
  FULL_CLASS_ID,
  must,
  ok,
  setMaxEntries,
  SHOW_ID,
} from '../secretary/waitlistJourneyFixture';
import {
  expectOnMyShows,
  offerDeclineButton,
  offerSpotAsSecretary,
  signedInPage,
} from '../secretary/waitlistJourneySteps';
import { CLOSEOUT_SCREENS, WAITLIST_SCREENS } from '../../e2e-helpers/guideWaitlistScreenNames';

/**
 * MYK9-2928: the exhibitor's waitlist screens (a full class, the waitlist payment step, an offer
 * on My Shows and its Decline question) and the secretary's closeout screens (the Close the show
 * step, its dialog, a closed show and the Reopen show dialog), read so the guides can quote them.
 *
 * These are the only screens of the guide walk that need a changed database: the exhibitor really
 * joins the full class and the secretary really offers the spot, both through the screens, and a
 * closed show is the seeded show marked completed. The caller restores the class and the show
 * (`restoreFullClass`, `markShowCompleted`'s undo). Nothing is paid, declined, closed or reopened:
 * every confirm dialog is opened and left with Escape.
 */
type Capture = (screen: string, scope?: string, settleFirst?: boolean) => Promise<string[]>;
const POPUP = '[role="dialog"], [role="alertdialog"]';

function expectShown(
  missed: string[],
  screens: readonly { screen: string; shows: RegExp }[],
  name: string,
  lines: string[]
) {
  const wanted = screens.find(s => s.screen === name);
  if (!wanted) throw new Error(`No screen named ${name}`);
  if (!lines.some(line => wanted.shows.test(line))) missed.push(`${name} (${wanted.shows})`);
}

/** The exhibitor joins the full class, the secretary offers the spot, the exhibitor reads the offer. */
export async function walkWaitlistScreens(
  browser: Browser,
  admin: SupabaseClient,
  exhibitor: Page,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  const seen = async (name: string, scope?: string, settleFirst = true) =>
    expectShown(missed, WAITLIST_SCREENS, name, await capture(name, scope, settleFirst));

  await exhibitor.goto(`/shows/${SHOW_ID}/register`);
  await exhibitor.getByRole('checkbox', { name: /^Select Willow$/ }).click();
  await exhibitor.getByRole('button', { name: /^Next$/ }).click();
  await expect(exhibitor.getByRole('heading', { name: /^Classes for / })).toBeVisible({
    timeout: 15_000,
  });
  const card = exhibitor
    .locator('.myk9-element-card')
    .filter({ hasText: /Handler Discrimination/ });
  await expect(card.getByText('Full: join waitlist')).toBeVisible({ timeout: 15_000 });
  await seen('exhibitor: register, full class');

  await clickClearOfStickyChrome(exhibitor, chipById(exhibitor, `chip-${FULL_CLASS_ID}`));
  await expect(card.getByText('On your waitlist request')).toBeVisible({ timeout: 10_000 });
  await seen('exhibitor: register, class selected');
  await exhibitor.getByRole('button', { name: /^Next$/ }).click();
  await expect(exhibitor.getByRole('heading', { name: 'Payment Information' })).toBeVisible({
    timeout: 15_000,
  });
  await seen('exhibitor: register, waitlist payment');
  await exhibitor.getByText(/I have read and agree to the .* entry agreement/i).click();
  await exhibitor.getByRole('button', { name: /^Join waitlist$/ }).click();
  await expect(exhibitor).toHaveURL(/\/checkout\/success\?waitlist=1/, { timeout: 20_000 });

  // A spot opens (the club raises the cap), and the secretary offers it to Willow.
  await setMaxEntries(admin, 2);
  await offerSpotAsSecretary(browser, 'Willow');

  await expectOnMyShows(exhibitor, 'Willow', /Spot offered/);
  await seen('exhibitor entries: waitlist offer', '[aria-label="Waitlist offer for Willow"]');
  await offerDeclineButton(exhibitor, 'Willow').click();
  await exhibitor.locator(POPUP).first().waitFor();
  await seen('exhibitor entries: Give up this spot?', POPUP);
  await exhibitor.getByRole('button', { name: 'Keep my spot' }).click();
  return missed;
}

/**
 * A fresh device downloads the whole show before Close or Reopen appears, which can pass 30 s on a
 * CI runner (MYK9-3638).
 */
const COLD_SHOW_LOAD_MS = 60_000;

/** The secretary's Close the show step and its dialog; nothing is confirmed. */
export async function walkCloseoutScreens(page: Page, capture: Capture): Promise<string[]> {
  const missed: string[] = [];
  await page.goto(`/shows/${SHOW_ID}/results?step=close`);
  await page
    .getByRole('button', { name: /^Close the show$/ })
    .waitFor({ timeout: COLD_SHOW_LOAD_MS });
  expectShown(
    missed,
    CLOSEOUT_SCREENS,
    'secretary: Close the show',
    await capture('secretary: Close the show')
  );
  await page.getByRole('button', { name: /^Close the show$/ }).click();
  await page.getByRole('alertdialog').waitFor();
  expectShown(
    missed,
    CLOSEOUT_SCREENS,
    'secretary: Close the show, dialog',
    await capture('secretary: Close the show, dialog', '[role="alertdialog"]')
  );
  await page.keyboard.press('Escape');
  return missed;
}

/** Marks the seeded show completed, the state Close the show leaves; returns the undo. */
export async function markShowCompleted(admin: SupabaseClient): Promise<() => Promise<void>> {
  const before = await must(
    'read show status',
    admin.from('shows').select('status, closed_at').eq('id', SHOW_ID).single()
  );
  await ok(
    'mark show completed',
    admin
      .from('shows')
      .update({ status: 'completed', closed_at: new Date().toISOString() })
      .eq('id', SHOW_ID)
  );
  return async () => {
    await ok(
      'restore show status',
      admin
        .from('shows')
        .update({ status: before.status, closed_at: before.closed_at })
        .eq('id', SHOW_ID)
    );
  };
}

/** A closed show's Close step and the Reopen show question; nothing is reopened. */
export async function walkClosedShowScreens(
  browser: Browser,
  captureFor: (page: Page) => Capture
): Promise<string[]> {
  const missed: string[] = [];
  const page = await signedInPage(
    browser,
    signInAsSecretary,
    `/shows/${SHOW_ID}/results?step=close`
  );
  const capture = captureFor(page);
  try {
    await page
      .getByRole('button', { name: /^Reopen show$/ })
      .waitFor({ timeout: COLD_SHOW_LOAD_MS });
    expectShown(
      missed,
      CLOSEOUT_SCREENS,
      'secretary: closed show',
      await capture('secretary: closed show')
    );
    await page.getByRole('button', { name: /^Reopen show$/ }).click();
    await page.getByRole('dialog').waitFor();
    expectShown(
      missed,
      CLOSEOUT_SCREENS,
      'secretary: Reopen show, dialog',
      await capture('secretary: Reopen show, dialog', '[role="dialog"]')
    );
    await page.keyboard.press('Escape');
  } finally {
    await page.context().close();
  }
  return missed;
}
