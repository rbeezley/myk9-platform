import { expect, test, type Browser, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cleanupDisposableEntry,
  getIsolatedAdminClient,
  isIsolatedTarget,
  seedDisposableEntry,
  type DisposableEntry,
} from '../helpers/isolatedFixtures';
import { signInAsExhibitor, signInAsSecretary } from '../helpers/testUsers';

/**
 * Suite category: nightly (stateful, isolated target only).
 *
 * MYK9-2573, Phase 5 of docs/plan-class-change-requests.md: the exhibitor asks for a class
 * change from My Entries, the request shows as waiting, the secretary sees it in Class changes
 * with from / to / trial / reason, Accepts it, Undo restores it, and a Decline keeps its reason
 * on the exhibitor's row. Then the show's first switch ("after entries close") is turned off and
 * entries closed: the exhibitor is no longer offered "Change class...".
 *
 * Setup and teardown use the service role against the LOCAL database only
 * (`getIsolatedAdminClient` refuses any other host). The disposable dog and entry are deleted and
 * the show's close date and switch are put back in `afterAll`, even when a step fails.
 *
 * The SQL side of both switches is `supabase/tests/myk9_1929_class_change_request_test.sql`
 * (own entry only, full or started class, the show's switch off after close, take-back); this
 * walk does not repeat it.
 */

// Show-day fixture show (seed-demo.sql): published, entries open until 2027-01-06.
const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
/** Interior Advanced, Trial 1. The exhibitor's own Willow is entered here (the seed's template). */
const FROM_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000032';
const FROM_CLASS_NAME = 'Interior Advanced';
const TEMPLATE_ENTRY_ID = 'dededede-0000-0000-0000-000000000052';
/** Buried Master, Trial 2: another trial, so the request line names it. */
const TO_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000034';
const TO_CLASS_NAME = 'Buried Master';
const REASON_LABEL = 'Entered the wrong level';
const DECLINE_REASON = 'The Master class is full of judges for that dog';

interface ShowSwitches {
  entry_close_date: string | null;
  allow_class_changes_after_close: boolean;
}

async function must<T>(
  label: string,
  query: PromiseLike<{ data: T | null; error: { message: string } | null }>
): Promise<T> {
  const { data, error } = await query;
  if (error || data === null) throw new Error(`${label}: ${error?.message ?? 'no data'}`);
  return data;
}

async function entryRow(admin: SupabaseClient, entryId: string) {
  return must(
    'read entry',
    admin
      .from('entries')
      .select(
        'class_id, entry_status, class_change_target_class_id, class_change_reason, special_requests'
      )
      .eq('id', entryId)
      .single()
  );
}

/** The dog's entries that are not deleted: an accepted change leaves a moved source and a new entry. */
async function liveEntries(admin: SupabaseClient, dogId: string) {
  return must(
    'read dog entries',
    admin
      .from('entries')
      .select('id, class_id, entry_status')
      .eq('dog_id', dogId)
      .is('deleted_at', null)
      .neq('entry_status', 'moved')
  );
}

async function signedInPage(
  browser: Browser,
  signIn: (page: Page, returnTo: string) => Promise<unknown>,
  returnTo: string
): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, returnTo);
  return page;
}

test.describe('Class change request: exhibitor asks, secretary accepts, undoes, declines', () => {
  test.skip(
    !isIsolatedTarget(),
    'Stateful: writes an entry and the show switches. Runs only against the isolated local target.'
  );
  // One runner: the disposable dog and the show's switches are shared state, so a second
  // browser project would race the first (as other stateful specs, `browserName` skips).
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Stateful shared fixture: runs on the chromium project only.'
  );
  test.describe.configure({ mode: 'serial' });
  // Two signed-in roles and a replicated sync each: well past the 30 s default.
  test.setTimeout(240_000);

  let admin: SupabaseClient;
  let seed: DisposableEntry | null = null;
  let original: ShowSwitches | null = null;

  test.beforeAll(async () => {
    admin = getIsolatedAdminClient();
    original = await must<ShowSwitches>(
      'read show switches',
      admin
        .from('shows')
        .select('entry_close_date, allow_class_changes_after_close')
        .eq('id', SHOW_ID)
        .single()
    );
    seed = await seedDisposableEntry({
      showId: SHOW_ID,
      classId: FROM_CLASS_ID,
      templateEntryId: TEMPLATE_ENTRY_ID,
      label: 'E2E Class Change',
    });
  });

  test.afterAll(async () => {
    // Each restore is attempted on its own, so one failure never strands the other.
    const failures: string[] = [];
    if (original) {
      const { error } = await admin.from('shows').update(original).eq('id', SHOW_ID);
      if (error) failures.push(`restore show switches: ${error.message}`);
    }
    if (seed) {
      try {
        // An accepted change adds a second entry for the dog; it goes before the dog does.
        const { error: entriesError } = await admin
          .from('entries')
          .delete()
          .eq('dog_id', seed.dogId)
          .neq('id', seed.entryId);
        if (entriesError) throw new Error(`delete moved entries: ${entriesError.message}`);
        await cleanupDisposableEntry(seed);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (failures.length > 0) throw new Error(failures.join('; '));
  });

  test('ask, wait, accept, undo, decline, then no ask after the switch (MYK9-2573)', async ({
    browser,
  }) => {
    const entry = seed!;
    const dogName = entry.callName;
    const changeButton = (page: Page) =>
      page.getByRole('button', { name: `Change class: ${dogName} out of ${FROM_CLASS_NAME}` });
    // This disposable dog's card: the nearest ancestor of its name that holds a class row.
    const dogCard = (page: Page) =>
      page
        .getByText(dogName, { exact: true })
        .locator('xpath=ancestor::*[.//button[starts-with(@aria-label, "Requirements for")]][1]');
    // My Entries follows the server on a reload; retry the reload until the row shows it.
    const expectDogCard = (page: Page, check: () => Promise<void>) =>
      expect(async () => {
        await page.reload();
        await check();
      }).toPass({ timeout: 90_000, intervals: [2_000] });

    const exhibitor = await signedInPage(browser, signInAsExhibitor, '/exhibitor/entries');
    const secretary = await signedInPage(
      browser,
      signInAsSecretary,
      `/shows/${SHOW_ID}/entries?tab=exceptions&exception=move-ups`
    );

    await test.step('the exhibitor asks for a class change from My Entries', async () => {
      await expect(changeButton(exhibitor)).toBeVisible({ timeout: 60_000 });
      await changeButton(exhibitor).click();
      const sheet = exhibitor.getByRole('dialog');
      await sheet.getByRole('radio', { name: new RegExp(`^${TO_CLASS_NAME}`) }).click();
      await sheet.getByRole('radio', { name: REASON_LABEL }).click();
      await sheet.getByRole('button', { name: /^Send/ }).click();
      await expect(
        dogCard(exhibitor).getByText(
          `Change requested: ${TO_CLASS_NAME}. Waiting for the secretary.`
        )
      ).toBeVisible({ timeout: 30_000 });

      // The server holds the request; the entry has not moved.
      expect(await entryRow(admin, entry.entryId)).toMatchObject({
        class_id: FROM_CLASS_ID,
        entry_status: 'move-up-requested',
        class_change_target_class_id: TO_CLASS_ID,
        class_change_reason: 'wrong_level',
      });
    });

    const cardFor = () =>
      secretary
        .locator('[data-testid="class-change-line"]')
        // CardContent is the one ancestor with the exact `p-4` class (`gap-4` also contains "p-4").
        .locator(
          'xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " p-4 ")][1]'
        )
        .filter({ hasText: dogName });

    await test.step('the secretary sees it with from, to, trial and reason', async () => {
      await secretary.reload();
      const request = cardFor();
      await expect(request).toBeVisible({ timeout: 60_000 });
      await expect(request.getByTestId('class-change-line')).toContainText(`${FROM_CLASS_NAME}`);
      await expect(request.getByTestId('class-change-line')).toContainText(TO_CLASS_NAME);
      await expect(request.getByTestId('class-change-target-facts')).toContainText(/^in .*Trial 2/);
      await expect(request).toContainText(/From .*Trial 1/);
      await expect(request).toContainText(REASON_LABEL);
    });

    await test.step('Accept moves the dog to the class asked for; Undo returns the request', async () => {
      await cardFor().getByRole('button', { name: 'Accept' }).click();
      // Accepting is the move-up machinery: the source is marked moved and a destination
      // entry is made in the class asked for.
      await expect
        .poll(() => liveEntries(admin, entry.dogId), { timeout: 30_000 })
        .toEqual([expect.objectContaining({ class_id: TO_CLASS_ID })]);
      expect((await entryRow(admin, entry.entryId)).entry_status).toBe('moved');
      // The exhibitor's own row for this dog follows: now in the class asked for.
      await expectDogCard(exhibitor, async () => {
        await expect(dogCard(exhibitor)).toContainText(TO_CLASS_NAME, { timeout: 5_000 });
        await expect(dogCard(exhibitor).getByText('Change requested')).toHaveCount(0);
      });

      await secretary.getByRole('button', { name: 'Undo' }).click();
      // Owner decision (MYK9-2122): Undo puts the request back to waiting, not a plain entry.
      await expect
        .poll(() => liveEntries(admin, entry.dogId), { timeout: 30_000 })
        .toEqual([expect.objectContaining({ id: entry.entryId, class_id: FROM_CLASS_ID })]);
      expect(await entryRow(admin, entry.entryId)).toMatchObject({
        entry_status: 'move-up-requested',
        class_change_target_class_id: TO_CLASS_ID,
      });
      // ...and the exhibitor's row is back in the first class, waiting again.
      await expectDogCard(exhibitor, async () => {
        const card = dogCard(exhibitor);
        await expect(card).toContainText(FROM_CLASS_NAME, { timeout: 5_000 });
        await expect(
          card.getByText(`Change requested: ${TO_CLASS_NAME}. Waiting for the secretary.`)
        ).toBeVisible({ timeout: 5_000 });
      });
    });

    await test.step('Decline keeps its reason on the exhibitor row', async () => {
      await secretary.reload();
      const request = cardFor();
      await expect(request).toBeVisible({ timeout: 60_000 });
      await request.getByRole('button', { name: 'Decline' }).click();
      const dialog = secretary.getByRole('dialog', { name: 'Decline class change' });
      await dialog.getByLabel('Reason (optional)').fill(DECLINE_REASON);
      await dialog.getByRole('button', { name: 'Decline', exact: true }).click();
      await expect(cardFor()).toHaveCount(0, { timeout: 30_000 });
      // The decline is a replicated write, so the server row follows the page.
      await expect
        .poll(() => entryRow(admin, entry.entryId), { timeout: 30_000 })
        .toMatchObject({
          class_id: FROM_CLASS_ID,
          entry_status: 'confirmed',
          special_requests: `Move-up denied: ${DECLINE_REASON}`,
        });

      await exhibitor.reload();
      await expect(
        dogCard(exhibitor).getByText(`Class change declined: ${DECLINE_REASON}`)
      ).toBeVisible({
        timeout: 60_000,
      });
    });

    await test.step('switch 1 alone decides: closed entries, then the switch off', async () => {
      // Entries closed with the switch ON: the declined row may still ask.
      const yesterday = new Date(Date.now() - 36 * 3_600_000).toISOString();
      await must(
        'close entries, switch on',
        admin
          .from('shows')
          .update({ entry_close_date: yesterday, allow_class_changes_after_close: true })
          .eq('id', SHOW_ID)
          .select('id')
          .single()
      );
      await exhibitor.reload();
      await expect(dogCard(exhibitor)).toBeVisible({ timeout: 60_000 });
      await expect(changeButton(exhibitor)).toBeVisible();

      // Now ONLY the switch changes: the same row stays, without the button.
      await must(
        'turn the switch off',
        admin
          .from('shows')
          .update({ allow_class_changes_after_close: false })
          .eq('id', SHOW_ID)
          .select('id')
          .single()
      );
      await exhibitor.reload();
      await expect(dogCard(exhibitor)).toBeVisible({ timeout: 60_000 });
      await expect(changeButton(exhibitor)).toHaveCount(0);
    });
  });
});
