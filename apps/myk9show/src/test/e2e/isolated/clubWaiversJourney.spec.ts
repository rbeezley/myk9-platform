import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { TEST_USERS, signInAsExhibitor, signInAsSecretary } from '../helpers/testUsers';
import {
  aSelectedClass,
  clickClearOfStickyChrome,
  selectFirstDogAndContinue,
  waitForChipsToSettle,
} from '../registration/wizardChips';

/**
 * Suite category: regression (isolated only).
 *
 * MYK9-3064 (PR 3b-3, the switch that turns club waivers on): the club waiver library walked in a
 * real browser, one role at a time. SQL tests (`myk9_3064_club_waivers_test.sql`) cover the
 * server rules; this proves the screens join up.
 *
 *   1. The secretary opens Edit show > Venue, rules & features, turns on "Require club waivers", adds a
 *      waiver from the card and ticks it: the show now requires it (read back with the service key).
 *   2. The exhibitor enters the show: the Payment step shows the waiver and asks for a typed full
 *      name, and says so until she types it. The walk stops before card checkout (Stripe).
 *   3. A paper acceptance on file for a dog already entered (planted with the service key, as the
 *      desk would record it) shows on the secretary's entry form, with the accepted text.
 *
 * Fixture: the seeded Heartland show and its club. The spec's waiver, picks, acceptance and cart
 * lines are removed before and after. Writes real rows, so it skips unless the target is the
 * isolated stack.
 */

const SHOW_ID = LIVE_SECRETARY_SHOW_ID;
const TITLE_PREFIX = 'E2E club waiver';
const WAIVER_BODY =
  'I release the hosting club from claims arising from my dog taking part in this trial.';
const UNSIGNED_REASON = 'Read the club waivers, then type your full name to accept them.';

test.describe.configure({ mode: 'serial', timeout: 240_000 });
// One project only (Codex PR 5335 r1): the walk changes the shared Heartland show's waiver
// requirement, so a second browser project running it at the same time would see the other's
// waiver at Payment. playwright.ci.config.ts runs chromium alone, with one worker.
test.skip(!isIsolatedTarget(), 'writes real rows: isolated Supabase target only');
test.skip(
  !TEST_USERS.SECRETARY?.password || !TEST_USERS.DEMO_EXHIBITOR?.password,
  'Requires the secretary and demo exhibitor credentials'
);

const title = `${TITLE_PREFIX} ${Date.now()}`;

async function snap(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: 'image/png' });
}

/**
 * Removes this run's waiver (or, before the walk, an earlier run's left over for an hour or more),
 * with the show's picks of it and any acceptance of it. Never another live run's rows.
 */
async function removeSpecWaivers(which: 'this run' | 'stale') {
  const client = getIsolatedAdminClient();
  const query = client.from('club_waiver_versions').select('waiver_id');
  const { data: versions, error } =
    which === 'this run'
      ? await query.eq('title', title)
      : await query
          .like('title', `${TITLE_PREFIX}%`)
          .lt('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if (error) throw new Error(`Could not read spec waivers: ${error.message}`);
  const waiverIds = [...new Set((versions ?? []).map(row => row.waiver_id as string))];
  if (waiverIds.length === 0) return;
  for (const [table, column] of [
    ['waiver_acceptances', 'waiver_id'],
    ['show_waivers', 'waiver_id'],
    ['club_waiver_versions', 'waiver_id'],
    ['club_waivers', 'id'],
  ] as const) {
    const { error: deleteError } = await client.from(table).delete().in(column, waiverIds);
    if (deleteError) throw new Error(`Could not clear ${table}: ${deleteError.message}`);
  }
}

async function userIdFor(email: string): Promise<string> {
  const { data, error } = await getIsolatedAdminClient().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(`Could not list users: ${error.message}`);
  const id = data.users.find(user => user.email === email)?.id;
  if (!id) throw new Error(`No seeded user ${email}`);
  return id;
}

/** The demo exhibitor's new cart line for the class this walk picked: nothing another test made. */
async function removeWalkCartLines(classId: string | null, preexisting: Set<string>) {
  const client = getIsolatedAdminClient();
  if (!classId) return;
  const { data: after, error: afterError } = await client
    .from('entry_cart_items')
    .select('id, entry_carts!inner(exhibitor_profiles!inner(auth_user_id))')
    .eq('class_id', classId)
    .eq(
      'entry_carts.exhibitor_profiles.auth_user_id',
      await userIdFor(TEST_USERS.DEMO_EXHIBITOR.email)
    );
  if (afterError) throw new Error(`Could not read cart lines: ${afterError.message}`);
  const created = (after ?? []).map(line => line.id as string).filter(id => !preexisting.has(id));
  if (created.length) await client.from('entry_cart_items').delete().in('id', created);
}

async function specWaiver(): Promise<{ waiverId: string; versionId: string } | null> {
  const { data, error } = await getIsolatedAdminClient()
    .from('club_waiver_versions')
    .select('id, waiver_id')
    .eq('title', title)
    .maybeSingle();
  if (error) throw new Error(`Could not read the spec waiver: ${error.message}`);
  return data ? { waiverId: data.waiver_id as string, versionId: data.id as string } : null;
}

test.beforeAll(async () => {
  test.skip(test.info().project.name !== 'chromium', 'one project: shared show requirement');
  await removeSpecWaivers('stale');
});
test.afterAll(() => removeSpecWaivers('this run'));

test('the secretary adds a club waiver and requires it for the show', async ({ page }, info) => {
  await signInAsSecretary(page, `/shows/${SHOW_ID}?edit=true&editTab=venue`);
  const require = page.getByRole('switch', { name: 'Require club waivers', exact: true });
  await expect(require).toBeVisible({ timeout: 60_000 });
  await require.scrollIntoViewIfNeeded();
  if ((await require.getAttribute('aria-checked')) !== 'true') await require.click();
  await expect(require).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: 'Add a waiver', exact: true }).click();
  const editor = page.getByRole('group', { name: 'Add a waiver' });
  await editor.getByLabel('Name', { exact: true }).fill(title);
  await editor.getByLabel('Text exhibitors read', { exact: true }).fill(WAIVER_BODY);
  await editor.getByRole('button', { name: 'Add waiver', exact: true }).click();
  await expect(editor).toBeHidden({ timeout: 30_000 });

  const pick = page.getByRole('checkbox', { name: new RegExp(`^${title} version 1`) });
  await expect(pick).toBeVisible({ timeout: 30_000 });
  await pick.click();
  await expect(pick).toBeChecked({ timeout: 30_000 });
  // The switch and the pick are written by the panel's one Save (MYK9-3697).
  const save = page.getByRole('button', { name: 'Save Changes', exact: true });
  await save.click();
  await expect(save).toHaveCount(0, { timeout: 60_000 });

  await expect
    .poll(
      async () => {
        const waiver = await specWaiver();
        if (!waiver) return 'no waiver';
        const { data } = await getIsolatedAdminClient()
          .from('show_waivers')
          .select('waiver_id')
          .eq('show_id', SHOW_ID)
          .eq('waiver_id', waiver.waiverId);
        return data?.length === 1 ? 'required' : 'not required';
      },
      { timeout: 30_000, message: 'the show does not require the new waiver' }
    )
    .toBe('required');
  await page.goto(`/shows/${SHOW_ID}?edit=true&editTab=venue`);
  await expect(pick).toBeChecked({ timeout: 60_000 });
  await require.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await snap(page, info, 'secretary-club-waivers-card');
});

test('the exhibitor must type her full name at Payment', async ({ page }, info) => {
  const client = getIsolatedAdminClient();
  const { data: existing, error } = await client.from('entry_cart_items').select('id');
  if (error) throw new Error(`Could not read cart lines: ${error.message}`);
  const preexisting = new Set((existing ?? []).map(item => item.id as string));
  let selectedClassId: string | null = null;
  try {
    await signInAsExhibitor(page, `/shows/${SHOW_ID}/register`);
    await selectFirstDogAndContinue(page);
    await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
      timeout: 30_000,
    });
    await waitForChipsToSettle(page);
    const selected = await aSelectedClass(page);
    // Only a line this walk added is removed afterwards, never one it found in the cart.
    if (selected.added) selectedClassId = selected.id.replace(/^(chip|single)-/, '');
    // The seeded exhibitor already has other dogs in that class: leave each handler to the show.
    const clashes = page.getByTestId('handler-clashes');
    if (await clashes.isVisible({ timeout: 3_000 }).catch(() => false)) {
      const decide = clashes.getByRole('checkbox', { name: 'Decide at the show', checked: false });
      for (let left = await decide.count(); left > 0; left = await decide.count()) {
        await decide.first().click();
        await expect(decide).toHaveCount(left - 1);
      }
    }
    const next = page.getByRole('button', { name: /^Next$/ });
    await expect(next).toBeEnabled({ timeout: 10_000 });
    await clickClearOfStickyChrome(page, next);
    await expect(page.getByRole('heading', { name: 'Payment Information' })).toBeVisible({
      timeout: 30_000,
    });

    // The registry's entry agreement comes first; with it ticked, only the waiver holds Pay back.
    await page.getByText(/I have read and agree to the .* entry agreement/i).click();
    const pay = page.getByRole('button', { name: /^Pay \$/ });

    const section = page.getByRole('region', { name: 'Club waivers' });
    await expect(section).toBeVisible({ timeout: 30_000 });
    await section.getByRole('button', { name: `${title} (version 1)` }).click();
    await expect(section.getByText(WAIVER_BODY)).toBeVisible();
    await expect(page.getByText(UNSIGNED_REASON).first()).toBeVisible();
    await expect(pay).toBeDisabled();
    await section.scrollIntoViewIfNeeded();
    await snap(page, info, 'exhibitor-payment-unsigned');

    await section.getByLabel('Type your full name to sign').fill('Demo Exhibitor');
    await expect(page.getByText(UNSIGNED_REASON)).toHaveCount(0);
    await expect(pay).toBeEnabled();
    await snap(page, info, 'exhibitor-payment-signed');
  } finally {
    await removeWalkCartLines(selectedClassId, preexisting);
  }
});

test("the secretary sees the waiver on file on the dog's entry form", async ({ page }, info) => {
  const client = getIsolatedAdminClient();
  const waiver = await specWaiver();
  expect(waiver, 'the first test made the waiver').not.toBeNull();

  // An active entry of the show whose dog has an owner on file: the desk's paper signer.
  const { data: entries, error } = await client
    .from('entries')
    .select('id, dog_id, dogs!inner(owner_id)')
    .eq('show_id', SHOW_ID)
    .is('deleted_at', null)
    .not('dogs.owner_id', 'is', null)
    .limit(1);
  if (error) throw new Error(`Could not read entries: ${error.message}`);
  const entry = entries?.[0];
  // The embedded dog is one row; the generated types call it a list.
  const dog = (Array.isArray(entry?.dogs) ? entry.dogs[0] : entry?.dogs) as
    { owner_id: string } | undefined;
  expect(dog?.owner_id, 'the seeded show has an entry with an owner on file').toBeTruthy();

  const secretaryId = await userIdFor(TEST_USERS.SECRETARY.email);

  const { error: insertError } = await client.from('waiver_acceptances').insert({
    show_id: SHOW_ID,
    dog_id: entry!.dog_id,
    waiver_id: waiver!.waiverId,
    waiver_version_id: waiver!.versionId,
    signer_person_id: dog!.owner_id,
    method: 'paper',
    recorded_by: secretaryId,
  });
  if (insertError) throw new Error(`Could not plant the acceptance: ${insertError.message}`);

  await signInAsSecretary(page, `/secretary/entries/${SHOW_ID}?entry=${entry!.id}`);
  const onFile = page.getByRole('region', { name: 'Club waivers on file' });
  await expect(onFile).toBeVisible({ timeout: 60_000 });
  await expect(onFile.getByText(title)).toBeVisible();
  await expect(onFile.getByText('Paper on file')).toBeVisible();
  await onFile
    .getByRole('button', { name: new RegExp(`^View the ${title} text accepted for`) })
    .click();
  await expect(page.getByText(WAIVER_BODY).first()).toBeVisible({ timeout: 30_000 });
  await snap(page, info, 'secretary-waiver-on-file');
});
