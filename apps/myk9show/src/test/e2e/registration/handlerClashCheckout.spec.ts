import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DATA_REQUIRED } from '../helpers/liveCanary';
import { signInAsExhibitor } from '../helpers/testUsers';
import { waitlistAdmin } from '../secretary/waitlistJourneyFixture';
import { signedInPage } from '../secretary/waitlistJourneySteps';
import {
  assertSandboxHasNoSharedWebhookEndpoints,
  deliverCheckoutCompleted,
  payOnStripeCheckout,
  routeStripeReturnThroughAllowedOrigin,
  stripeTestKey,
} from '../secretary/waitlistStripe';
import { applyRegistrationClock } from './seedRoster';
import { chipById, clickClearOfStickyChrome } from './wizardChips';
import {
  CLASS_ID,
  CLASS_NAME,
  DOGS,
  journeyEntries,
  prepareClashJourney,
  removeClashJourney,
  SHOW_ID,
  TRIAL_ID,
  type ClashDogName,
  type ClashJourneySnapshot,
} from './handlerClashCheckoutFixture';

/**
 * Suite category: nightly (stateful, seeded Playwright Regression only).
 *
 * MYK9-2760: the online handler-clash prompt (MYK9-2021) through a real Stripe test-mode checkout.
 * The exhibitor enters Willow and Ranger, one owner, in the same class; the Classes step asks who
 * handles the second dog; the exhibitor types a name, pays on Stripe's hosted Checkout with the
 * test card, the payment webhook fulfils the cart, and the saved entry carries the typed name
 * (MYK9-2672). The unit tests and `supabase/tests/myk9_2672_online_entry_handler_name_test.sql`
 * cover the mapping and the SQL; this is the end-to-end walk the issue's verifier did by hand.
 *
 * What is real and what the runner stands in for is the wait-list paid leg's arrangement
 * (`secretary/waitlistStripe.ts`): the cart's Pay calls the local `stripe-checkout`, whose return
 * URLs are re-pointed at an allow-listed origin, and the `checkout.session.completed` event Stripe
 * recorded is delivered to the local `stripe-webhook`, which re-reads the session from Stripe and
 * fulfils only a paid one. Teardown removes the journey's entries (handlerClashCheckoutFixture.ts).
 */

// Same reason as the wait-list journey: keep the trace of a failed pay.
test.use({ trace: 'retain-on-failure' });

/** Unique per run, so a stale row from an earlier run can never satisfy the assertion. */
const TYPED_HANDLER = `Clash Handler ${Date.now().toString(36)}`;
/**
 * Willow is selected first and Ranger second, so the prompt must ask about Ranger (the later dog,
 * `findHandlerClashes`). Fixed here rather than read from the prompt under test, so a wizard that
 * asked about the wrong dog, or wrote the name to the wrong entry, fails (MYK9-2760 review).
 */
const SUBJECT: ClashDogName = 'Ranger';
const CLASH_QUESTION =
  /^Willow and Ranger are both in .*Handler Discrimination Advanced.*\. Who handles Ranger\?$/;

/** Ticks this class's chip on the dog's own tab of the Classes step. */
async function selectClassFor(page: Page, dogName: ClashDogName) {
  await page.getByRole('tab', { name: new RegExp(`^${dogName}`) }).click();
  const chip = chipById(page, `chip-${CLASS_ID}`).locator('visible=true');
  await expect(chip).toBeEnabled({ timeout: 15_000 });
  await clickClearOfStickyChrome(page, chip);
  await expect(chip).toBeChecked();
}

test.describe('Online entry: handler clash -> Stripe checkout -> entry keeps the typed handler', () => {
  test.skip(
    !DATA_REQUIRED,
    'Stateful: enters two dogs and pays. Runs only on the seeded isolated Playwright Regression target.'
  );
  test.skip(
    !stripeTestKey(),
    'Needs STRIPE_TEST_SECRET_KEY (a Stripe sandbox sk_test_ key) to pay on test-mode Checkout; ' +
      'the Nightly workflow supplies it from the repository secret.'
  );
  test.describe.configure({ mode: 'serial' });

  let admin: SupabaseClient;
  // Teardown deletes entries, so it runs only once setup has proved neither dog was entered
  // before: a failed precondition leaves the database as it found it.
  let snapshot: ClashJourneySnapshot | null = null;

  test.beforeAll(async () => {
    admin = waitlistAdmin();
    snapshot = await prepareClashJourney(admin);
  });

  test.afterAll(async () => {
    if (snapshot) await removeClashJourney(admin, snapshot);
  });

  test('a handler typed for the second dog is saved on its paid entry (MYK9-2760)', async ({
    browser,
  }) => {
    test.setTimeout(420_000);
    await test.step('the Stripe sandbox delivers to no shared Supabase project', () =>
      assertSandboxHasNoSharedWebhookEndpoints());

    const exhibitor = await signedInPage(
      browser,
      async (page, returnTo) => {
        await applyRegistrationClock(page);
        await signInAsExhibitor(page, returnTo);
      },
      `/shows/${SHOW_ID}/register`
    );
    await routeStripeReturnThroughAllowedOrigin(exhibitor, 'stripe-checkout');

    let successPath = '';
    await test.step('the exhibitor picks both dogs and the same class for each', async () => {
      await expect(exhibitor.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
        timeout: 20_000,
      });
      await exhibitor.getByRole('checkbox', { name: /^Select Willow$/ }).click();
      await exhibitor.getByRole('checkbox', { name: /^Select Ranger$/ }).click();
      await exhibitor.getByRole('button', { name: /^Next$/ }).click();

      await expect(exhibitor.getByRole('heading', { name: /^Classes for / })).toBeVisible({
        timeout: 15_000,
      });
      await selectClassFor(exhibitor, 'Willow');
      await selectClassFor(exhibitor, 'Ranger');
    });

    await test.step('the clash prompt asks who handles the second dog; a name is typed', async () => {
      const clashes = exhibitor.getByTestId('handler-clashes');
      await expect(clashes).toBeVisible({ timeout: 15_000 });
      const question = clashes.locator('label').filter({ hasText: /Who handles/ });
      await expect(question).toHaveCount(1);
      await expect(question).toHaveText(CLASH_QUESTION);

      const name = clashes.getByRole('textbox');
      await expect(name).toHaveAccessibleName(/Handler's name/);
      await name.fill(TYPED_HANDLER);
      await expect(clashes.getByRole('checkbox', { name: 'Decide at the show' })).not.toBeChecked();

      const next = exhibitor.getByRole('button', { name: /^Next$/ });
      await expect(next).toBeEnabled({ timeout: 10_000 });
      await clickClearOfStickyChrome(exhibitor, next);
    });

    await test.step('the exhibitor pays by card on Stripe test-mode Checkout', async () => {
      await expect(exhibitor.getByRole('heading', { name: 'Payment Information' })).toBeVisible({
        timeout: 15_000,
      });
      const card = exhibitor.getByRole('button', { name: /^Credit\/Debit Card/i });
      await expect(card).toBeVisible();
      await card.evaluate((button: HTMLElement) => button.click());
      await exhibitor.getByText(/I have read and agree to the .* entry agreement/i).click();
      const pay = exhibitor.getByRole('button', { name: /^Pay \$[\d,.]+$/ });
      await expect(pay).toBeEnabled({ timeout: 15_000 });
      await pay.click();

      const returnPath = await payOnStripeCheckout(exhibitor);
      expect(returnPath).toMatch(/^\/checkout\/success\?session_id=cs_test_/);
      const sessionId = new URLSearchParams(returnPath.split('?')[1]).get('session_id')!;

      await deliverCheckoutCompleted(sessionId);
      successPath = returnPath;
    });

    await test.step('the fulfilled entries: the typed name on the second dog only', async () => {
      await expect(async () => {
        expect(await journeyEntries(admin)).toHaveLength(2);
      }).toPass({ timeout: 30_000 });
      const entries = await journeyEntries(admin);
      const typed = entries.find(entry => entry.dog_id === DOGS[SUBJECT]);
      const other = entries.find(entry => entry.dog_id === DOGS.Willow);
      expect(typed, 'Ranger has a paid entry in the class').toBeTruthy();
      expect(other, 'Willow has a paid entry in the class').toBeTruthy();

      expect(typed!).toMatchObject({ handler: TYPED_HANDLER, payment_status: 'paid' });
      // A typed handler is a name, not an account (MYK9-2021): no person id is invented for it.
      expect(typed!.handler_id).toBeNull();
      expect(other!.handler).not.toBe(TYPED_HANDLER);
      expect(other!.payment_status).toBe('paid');
    });

    await test.step('TEMPORARY: guide screenshot E-08', async () => {
      await admin.from('clubs').update({ is_demo: false }).neq('id', '00000000-0000-0000-0000-000000000000');
      await exhibitor.setViewportSize({ width: 1280, height: 800 });
      await exhibitor.goto(successPath);
      await expect(exhibitor.getByText(/Your Entries/)).toBeVisible({ timeout: 60_000 });
      await exhibitor.waitForTimeout(4_000);
      await test.info().attach('E-08', {
        body: await exhibitor.screenshot(),
        contentType: 'image/png',
      });
    });

    await test.step("the trial's Entries list shows the typed handler on that dog", async () => {
      const row = exhibitor.getByRole('row').filter({ hasText: SUBJECT });
      const willowRow = exhibitor.getByRole('row').filter({ hasText: 'Willow' });
      await expect(async () => {
        await exhibitor.goto(`/shows/${SHOW_ID}/trials/${TRIAL_ID}?tab=entries`);
        await expect(row.filter({ hasText: CLASS_NAME })).toContainText(TYPED_HANDLER, {
          timeout: 10_000,
        });
        await expect(willowRow.filter({ hasText: CLASS_NAME })).not.toContainText(TYPED_HANDLER);
      }).toPass({ timeout: 60_000 });
    });

    await exhibitor.context().close();
  });
});
