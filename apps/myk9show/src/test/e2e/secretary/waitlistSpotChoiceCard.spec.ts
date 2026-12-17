import { expect, test } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DATA_REQUIRED } from '../helpers/liveCanary';
import { signInAsSecretary, TEST_USERS } from '../helpers/testUsers';
import {
  authUserId,
  DOGS,
  exhibitorProfileId,
  ok,
  prepareFullClass,
  queueBehind,
  restoreFullClass,
  rowFor,
  setMaxEntries,
  SHOW_ID,
  waitlistAdmin,
} from './waitlistJourneyFixture';
import { signedInPage } from './waitlistJourneySteps';

/**
 * Suite category: nightly (stateful, seeded Playwright Regression only).
 *
 * MYK9-2844: a walk of Show Desk's waitlist-spot card (`WaitlistSpotChoice`, MYK9-2834) on the
 * seed's full-class fixture (Handler Discrimination Advanced, `...045`). The show offers spots by
 * hand (automatic offering off), Willow waits online, and the club raises the cap so a spot opens:
 *
 *   the card names the class and Willow -> "Not now" puts it away until a reload -> Offer asks once,
 *   naming the email and the 48-hour payment window, and Cancel changes nothing -> Send offer
 *   makes the offer (the row is `offered`) and the card keeps an "Offer sent to Willow" line.
 *
 * Setup and teardown reuse the wait-list journey's service-role fixture, which refuses any
 * non-local Supabase host and puts the class, Juniper's seeded row and this spec's rows back in
 * `afterAll` (later specs in the same serial pass read this show).
 */

test.use({ trace: 'retain-on-failure' });

test.describe('Show Desk waitlist-spot card: ask, confirm, send (MYK9-2844)', () => {
  test.skip(
    !DATA_REQUIRED,
    'Stateful: opens a wait-list spot and sends an offer. ' +
      'Runs only on the seeded isolated Playwright Regression target.'
  );
  test.describe.configure({ mode: 'serial' });

  let admin: SupabaseClient;
  let snapshot: Awaited<ReturnType<typeof prepareFullClass>> | null = null;
  const since = new Date().toISOString();

  test.beforeAll(async () => {
    admin = waitlistAdmin();
    snapshot = await prepareFullClass(admin);
    // The card exists only where offers are made by hand (prepareFullClass turns them on).
    await ok(
      'turn automatic offers off',
      admin.from('shows').update({ waitlist_auto_offer: false }).eq('id', SHOW_ID)
    );
    const profileId = await exhibitorProfileId(
      admin,
      await authUserId(admin, TEST_USERS.DEMO_EXHIBITOR.email)
    );
    await queueBehind(admin, profileId, [{ dogId: DOGS.willow, joinedVia: 'online' }]);
    // A spot opens: the club raises the cap from one to two.
    await setMaxEntries(admin, 2);
  });

  test.afterAll(async () => {
    if (snapshot) await restoreFullClass(admin, snapshot, since);
  });

  test('the secretary answers an open spot from Show Desk', async ({ browser }) => {
    test.setTimeout(180_000);
    const secretary = await signedInPage(browser, signInAsSecretary, `/shows/${SHOW_ID}`);
    // The three states of the one section ("Needs attention"), told apart by what they offer.
    // Exact: the Show Desk strip around the card is labelled "Needs attention · <count>".
    const needsAttention = secretary.getByRole('region', { name: 'Needs attention', exact: true });
    // The card sits inside the folded Needs attention strip, which names the spot (MYK9-2968).
    const reveal = secretary.getByRole('button', { name: 'A waitlist spot is open' });
    const card = needsAttention.filter({
      has: secretary.getByRole('button', { name: 'Offer to Willow' }),
    });
    const confirm = needsAttention.filter({
      has: secretary.getByRole('button', { name: 'Send offer' }),
    });
    // Either line means the offer was made. This run is not on an origin the payment-link function
    // accepts, so the link may fail, and then the card keeps "Spot held ... payment link failed" (S5).
    const OFFERED = /Offer sent to Willow|Spot held for Willow/;
    const sent = needsAttention.filter({ hasText: OFFERED });
    const open = async () => {
      await secretary.goto(`/shows/${SHOW_ID}`);
      await expect(card.or(reveal)).toBeVisible({ timeout: 45_000 });
      if (await reveal.isVisible()) await reveal.click();
      await expect(card).toBeVisible();
    };

    await test.step('the card names the class and the dog next in line', async () => {
      await open();
      await expect(card).toContainText(/A spot opened in Handler Discrimination Advanced/);
      await expect(card).toContainText('Next in line: Willow');
      await expect(card.getByRole('button', { name: 'Offer to Willow' })).toBeEnabled();
      await expect(card.getByRole('link', { name: 'Open waitlist' })).toHaveAttribute(
        'href',
        `/shows/${SHOW_ID}/entries?tab=exceptions&exception=waitlist`
      );
    });

    await test.step('Not now puts the question away until the page is reloaded', async () => {
      await card.getByRole('button', { name: 'Not now' }).click();
      await expect(card).toHaveCount(0);
      await open();
    });

    await test.step('Offer asks once, naming the email and the payment window; Cancel sends nothing', async () => {
      await card.getByRole('button', { name: 'Offer to Willow' }).click();
      await expect(confirm).toContainText(/emails the exhibitor and gives them 48 hours to pay/);
      await expect(confirm).toContainText(/\(until .+\)/);
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(card).toBeVisible();
      expect((await rowFor(admin, DOGS.willow)).status).toBe('waiting');
    });

    await test.step('Send offer makes the offer and the card keeps a sent line', async () => {
      await card.getByRole('button', { name: 'Offer to Willow' }).click();
      await confirm.getByRole('button', { name: 'Send offer' }).click();
      await expect(sent).toContainText(OFFERED, { timeout: 30_000 });
      await expect(sent).toContainText(/Handler Discrimination Advanced/);
      await expect(sent.getByRole('link', { name: 'Open waitlist' })).toBeVisible();

      const willow = await rowFor(admin, DOGS.willow);
      expect(willow.status).toBe('offered');
      expect(willow.promoted_entry_id).toBeTruthy();
      const hoursLeft = (Date.parse(willow.offer_expires_at!) - Date.now()) / 3_600_000;
      expect(hoursLeft).toBeGreaterThan(47);
      expect(hoursLeft).toBeLessThanOrEqual(48.05);
      // The spot has left the list, so no question is left to ask.
      await expect(card).toHaveCount(0);
    });

    await secretary.context().close();
  });
});
