import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DATA_REQUIRED } from '../helpers/liveCanary';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';
import { signInAsSecretary } from '../helpers/testUsers';
import { waitlistAdmin } from './waitlistJourneyFixture';
import {
  PAID_FORM_ENTRIES,
  restoreSeededStatuses,
  stageWaiting,
  statusesOf,
  UNPAID_FORM_ENTRIES,
  WAITING,
} from './reviewEntriesCardFixture';

/**
 * Suite category: nightly (stateful, seeded Playwright Regression only).
 *
 * MYK9-2843: the Needs attention "Review entries" card answered in place (MYK9-2833), at a laptop
 * and a phone width. On the Heartland seed's two forms:
 *  - a PAID form (money received, MYK9-3189's balance line) offers Accept (the one filled button), Waitlist and Open
 *    entry, and no Decline, because a paid form is declined on the review screen where its
 *    refund is decided;
 *  - an UNPAID form also offers Decline;
 *  - offline, the three decision buttons are disabled and the card says "You're offline: reviews
 *    need a connection."; Open entry stays a link;
 *  - Accept writes the entries' status (read back from the database, not the page), shows the Undo
 *    toast, and Undo puts the entries back to waiting for review. Waitlist does the same with
 *    the stored status 'waitlisted' (MYK9-2846).
 *
 * Staging uses the service role against the LOCAL database only (`waitlistAdmin` refuses any
 * other host), and `afterAll` puts the seed's statuses back.
 */

const VIEWPORTS = [
  { name: 'laptop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

test.setTimeout(150_000);

/**
 * The card is the "Needs attention" section holding the Accept button. Located by role, not by a
 * test id: `InlineChoiceCard` takes its id as a prop, which the static test-id audit cannot read.
 * `.last()` is the innermost match should the strip's own section ever wrap it.
 */
const reviewCard = (page: Page) =>
  page
    .locator('section[aria-label="Needs attention"]')
    .filter({
      has: page.getByRole('button', { name: /^Accept \d+ entr/ }),
    })
    .last();

test.describe('Needs attention: Review entries card', () => {
  test.skip(
    !DATA_REQUIRED,
    'Stateful: stages which seeded forms wait for review and decides them. ' +
      'Runs only on the seeded isolated Playwright Regression target.'
  );
  test.describe.configure({ mode: 'serial' });

  let admin: SupabaseClient;

  test.beforeAll(() => {
    admin = waitlistAdmin();
  });

  test.afterAll(async () => {
    if (admin) await restoreSeededStatuses(admin);
  });

  async function openDashboard(page: Page, viewport: { width: number; height: number }) {
    await page.setViewportSize(viewport);
    await signInAsSecretary(page, '/');
    const card = reviewCard(page);
    await expect(card).toBeVisible({ timeout: 90_000 });
    return card;
  }

  for (const viewport of VIEWPORTS) {
    test(`a paid form offers Accept, Waitlist and Open entry, never Decline, at ${viewport.name} width`, async ({
      page,
    }) => {
      await stageWaiting(admin, PAID_FORM_ENTRIES);
      const card = await openDashboard(page, viewport);

      // MYK9-3189: the balance line, "paid in full" or "$180 paid, $90 still due".
      await expect(card.getByText(/paid in full|\$[1-9][\d,.]* paid, /)).toBeVisible();
      const accept = card.getByRole('button', { name: /^Accept \d+ entr/ });
      await expect(accept).toBeEnabled();
      await expect(card.getByRole('button', { name: /^Waitlist \d+ entr/ })).toBeEnabled();
      await expect(card.getByRole('link', { name: 'Open entry' })).toHaveAttribute(
        'href',
        /\/entries.*attention=pending/
      );
      await expect(card.getByRole('button', { name: /^Decline \d+ entr/ })).toHaveCount(0);

      // Accept is the recommended choice, so it alone is the filled button.
      const fill = (name: string | RegExp) =>
        card
          .getByRole(name === 'Open entry' ? 'link' : 'button', {
            name,
            ...(typeof name === 'string' ? { exact: true } : {}),
          })
          .evaluate(el => getComputedStyle(el).backgroundColor);
      const filled = await fill(/^Accept \d+ entr/);
      expect(filled).not.toBe('rgba(0, 0, 0, 0)');
      expect(await fill(/^Waitlist \d+ entr/)).not.toBe(filled);
      expect(await fill('Open entry')).not.toBe(filled);

      await expectNoHorizontalOverflow(page, `Review entries card at ${viewport.name} width`);
    });

    test(`an unpaid form also offers Decline at ${viewport.name} width`, async ({ page }) => {
      await stageWaiting(admin, UNPAID_FORM_ENTRIES);
      const card = await openDashboard(page, viewport);

      await expect(card.getByText(/\$0 paid, \$[\d,.]+ still due/)).toBeVisible();
      for (const name of [/^Accept \d+ entr/, /^Waitlist \d+ entr/, /^Decline \d+ entr/]) {
        await expect(card.getByRole('button', { name })).toBeEnabled();
      }
      await expect(card.getByRole('link', { name: 'Open entry' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `Unpaid review card at ${viewport.name} width`);
    });

    test(`offline disables the decisions and says why at ${viewport.name} width`, async ({
      page,
    }) => {
      await stageWaiting(admin, UNPAID_FORM_ENTRIES);
      const card = await openDashboard(page, viewport);
      const buttons = [/^Accept \d+ entr/, /^Waitlist \d+ entr/, /^Decline \d+ entr/].map(name =>
        card.getByRole('button', { name })
      );

      await page.context().setOffline(true);
      try {
        await expect(card.getByText("You're offline: reviews need a connection.")).toBeVisible();
        for (const button of buttons) await expect(button).toBeDisabled();
        await expect(card.getByRole('link', { name: 'Open entry' })).toBeVisible();
        await expectNoHorizontalOverflow(page, `Offline review card at ${viewport.name} width`);
      } finally {
        await page.context().setOffline(false);
      }
      await expect(card.getByText("You're offline: reviews need a connection.")).toHaveCount(0);
      for (const button of buttons) await expect(button).toBeEnabled();
    });
  }

  test('Accept updates the entries, shows Undo, and Undo restores them', async ({ page }) => {
    await stageWaiting(admin, PAID_FORM_ENTRIES);
    const card = await openDashboard(page, VIEWPORTS[0]);
    expect(await statusesOf(admin, PAID_FORM_ENTRIES)).toEqual(
      PAID_FORM_ENTRIES.map(() => WAITING)
    );

    await card.getByRole('button', { name: /^Accept \d+ entr/ }).click();

    // The card answers one form: every entry of it that was waiting is accepted.
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => statusesOf(admin, PAID_FORM_ENTRIES), { timeout: 15_000 })
      .toEqual(PAID_FORM_ENTRIES.map(() => 'confirmed'));

    await undo.click();
    await expect
      .poll(() => statusesOf(admin, PAID_FORM_ENTRIES), { timeout: 15_000 })
      .toEqual(PAID_FORM_ENTRIES.map(() => WAITING));
    // The card is still there with its choices, for the next decision.
    const again = reviewCard(page);
    await expect(again).toBeVisible();
    await expect(again.getByRole('button', { name: /^Accept \d+ entr/ })).toBeEnabled();
  });

  // MYK9-2846: Waitlist stores the decision on the entries ('waitlisted'), the way Accept stores
  // 'confirmed'. It used to store nothing while still showing the Undo toast.
  test('Waitlist updates the entries, shows Undo, and Undo restores them', async ({ page }) => {
    await stageWaiting(admin, PAID_FORM_ENTRIES);
    const card = await openDashboard(page, VIEWPORTS[0]);
    expect(await statusesOf(admin, PAID_FORM_ENTRIES)).toEqual(
      PAID_FORM_ENTRIES.map(() => WAITING)
    );

    await card.getByRole('button', { name: /^Waitlist \d+ entr/ }).click();

    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => statusesOf(admin, PAID_FORM_ENTRIES), { timeout: 15_000 })
      .toEqual(PAID_FORM_ENTRIES.map(() => 'waitlisted'));

    await undo.click();
    await expect(undo).toBeHidden();
    await expect
      .poll(() => statusesOf(admin, PAID_FORM_ENTRIES), { timeout: 15_000 })
      .toEqual(PAID_FORM_ENTRIES.map(() => WAITING));
    const again = reviewCard(page);
    await expect(again).toBeVisible();
    await expect(again.getByRole('button', { name: /^Waitlist \d+ entr/ })).toBeEnabled();
  });
});
