import { expect, test } from '@playwright/test';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { signInAsExhibitor, signInAsSecretary, TEST_USERS } from '../helpers/testUsers';
import { chipById, clickClearOfStickyChrome } from '../registration/wizardChips';
import { signedInPage } from '../secretary/waitlistJourneySteps';
import { DOGS } from '../secretary/waitlistJourneyFixture';
import {
  createDrawShow,
  drawRequests,
  endDrawPeriod,
  liveEntries,
  removeDrawShow,
  waitlist,
  type DrawShow,
} from './randomDrawFixture';

/**
 * Suite category: PR smoke and Regression (isolated only).
 *
 * MYK9-3775: a scent work random draw from entry to result, in a real browser.
 *
 *   1. The exhibitor enters two dogs in a class with one spot: draw requests, nothing charged.
 *   2. The secretary keys a mailed entry for a third dog through the desk wizard.
 *   3. The draw period ends and the secretary runs the draw from the Waitlist tab.
 *   4. One dog is offered the spot and two wait in drawn order; a reload shows the same result.
 *
 * The server picks the order, so nothing here assumes which dog wins. SQL tests
 * (`myk9_3045_*`, `myk9_3072_*`) cover the refusals and eligibility rules.
 */

const DOG_NAMES: Record<string, string> = {
  [DOGS.willow]: 'Willow',
  [DOGS.ranger]: 'Ranger',
  [DOGS.scout]: 'Scout',
};

test.use({ trace: 'retain-on-failure' });
test.describe.configure({ mode: 'serial', timeout: 300_000 });
test.skip(!isIsolatedTarget(), 'writes real rows: isolated Supabase target only');
test.skip(
  !TEST_USERS.SECRETARY?.password || !TEST_USERS.DEMO_EXHIBITOR?.password,
  'Requires the secretary and demo exhibitor credentials'
);

const fixture: DrawShow = { showId: '', classId: '' };

test.beforeAll(async () => {
  // Fails here, not mid-walk, if the target has no service key.
  getIsolatedAdminClient();
  await createDrawShow(fixture, `Random Draw Walk ${Date.now()}`);
});

test.afterAll(async () => {
  await removeDrawShow(fixture);
});

test('a random draw runs from entry to a saved result (MYK9-3775)', async ({ browser }) => {
  const { showId, classId } = fixture;
  const chip = `chip-${classId}`;

  await test.step('the exhibitor enters two dogs in the draw', async () => {
    const page = await signedInPage(browser, signInAsExhibitor, `/shows/${showId}/register`);
    await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('checkbox', { name: /^Select Willow$/ }).click();
    await page.getByRole('checkbox', { name: /^Select Ranger$/ }).click();
    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
      timeout: 30_000,
    });
    // Classes are picked one dog at a time, on that dog's tab.
    for (const dogName of ['Willow', 'Ranger']) {
      await page.getByRole('tab', { name: dogName }).click();
      await expect(page.getByRole('heading', { name: `Classes for ${dogName}` })).toBeVisible();
      await clickClearOfStickyChrome(page, chipById(page, chip));
      await expect(chipById(page, chip).and(page.locator('[data-checked]'))).toHaveCount(1);
    }
    // Two dogs of one owner in one class asks who handles the second.
    await page
      .getByTestId('handler-clashes')
      .getByRole('checkbox', { name: 'Decide at the show' })
      .click();
    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(page.getByText(/Your requests go into the draw/)).toBeVisible({ timeout: 30_000 });
    await page.getByText(/I have read and agree to the .* entry agreement/i).click();
    await page.getByRole('button', { name: /^Enter the draw$/ }).click();
    await expect(page.getByText(/You are entered in the draw/)).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  });

  await test.step('the secretary keys a mailed entry into the draw', async () => {
    const page = await signedInPage(browser, signInAsSecretary, `/secretary/register/${showId}`);
    await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
      timeout: 30_000,
    });
    // The desk lists every dog, so find hers by name first.
    await page.getByRole('textbox', { name: /^Search all dogs/ }).fill('Scout');
    await page.getByRole('checkbox', { name: /^Select Scout$/ }).click();
    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
      timeout: 30_000,
    });
    await clickClearOfStickyChrome(page, chipById(page, chip));
    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(page.getByText(/this mailed entry goes into the draw/)).toBeVisible({
      timeout: 30_000,
    });
    const agreed = page.getByRole('checkbox', { name: /entry agreement above/ });
    await expect(async () => {
      await clickClearOfStickyChrome(page, agreed);
      await expect(agreed).toBeChecked({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('button', { name: /^Enter the draw$/ }).click();
    await expect(page.getByRole('heading', { name: 'Mailed entry is in the draw' })).toBeVisible({
      timeout: 30_000,
    });
    await page.context().close();
  });

  // Three requests and nothing entered yet: the draw, not the order received, decides.
  const requested = await drawRequests(showId);
  expect(requested.map(r => [r.dog_id, r.joined_via, r.status]).sort()).toEqual(
    [
      [DOGS.willow, 'online', 'requested'],
      [DOGS.ranger, 'online', 'requested'],
      [DOGS.scout, 'mail_in', 'requested'],
    ].sort()
  );
  expect(await liveEntries(showId)).toEqual([]);

  await endDrawPeriod(showId);

  const secretary = await signedInPage(
    browser,
    signInAsSecretary,
    `/shows/${showId}/entries?tab=waitlist`
  );
  const panel = secretary.getByTestId('run-draw-panel');

  await test.step('the secretary checks the list and runs the draw', async () => {
    await expect(panel).toContainText('3 entries are waiting for the draw. 1 mailed, 2 online.', {
      timeout: 60_000,
    });
    await panel
      .getByRole('checkbox', { name: 'Every entry received in the draw period is on this list' })
      .click();
    await panel.getByRole('button', { name: 'Run the draw' }).click();
    const dialog = secretary.getByRole('alertdialog', { name: 'Run the draw?' });
    await expect(dialog).toContainText('all 3 entries');
    await dialog.getByRole('button', { name: 'Run the draw' }).click();
    await expect(panel).toContainText('3 requests: 1 drawn in, 2 waiting, 0 not eligible.', {
      timeout: 30_000,
    });
  });

  // The drawn order is the server's; the offer and the wait list must follow it exactly.
  const drawn = (await drawRequests(showId)).sort(
    (a, b) => (a.draw_position ?? 0) - (b.draw_position ?? 0)
  );
  expect(drawn.map(r => [r.draw_position, r.status])).toEqual([
    [1, 'drawn_in'],
    [2, 'waitlisted'],
    [3, 'waitlisted'],
  ]);
  const [winner, second, third] = drawn.map(r => r.dog_id) as [string, string, string];
  const rows = await waitlist(classId);
  expect(rows).toHaveLength(3);
  expect(rows.filter(row => row.status === 'offered').map(row => row.dog_id)).toEqual([winner]);
  expect(
    rows.filter(row => row.status === 'waiting').map(row => [row.position, row.dog_id])
  ).toEqual([
    [1, second],
    [2, third],
  ]);
  expect(await liveEntries(showId)).toEqual([
    expect.objectContaining({ dog_id: winner, entry_status: 'pending-payment' }),
  ]);
  const seedLine = await panel.getByText(/Seed /).innerText();

  await test.step('the saved result is the same after a reload', async () => {
    await secretary.reload();
    await expect(panel).toContainText('3 requests: 1 drawn in, 2 waiting, 0 not eligible.', {
      timeout: 60_000,
    });
    await expect(panel.getByText(/Seed /)).toHaveText(seedLine);
    await expect(panel.getByRole('button', { name: 'Run the draw' })).toHaveCount(0);
    const offered = secretary.getByTestId('waitlist-offered-group');
    await expect(offered).toContainText(DOG_NAMES[winner] as string, { timeout: 30_000 });
    const waiting = secretary
      .getByRole('listitem')
      .filter({ hasText: new RegExp(`${DOG_NAMES[second]}|${DOG_NAMES[third]}`) });
    // Each row shows its place in line, then the dog.
    await expect(waiting).toHaveText([
      new RegExp(`^1\\s*${DOG_NAMES[second]}`),
      new RegExp(`^2\\s*${DOG_NAMES[third]}`),
    ]);
  });
  await secretary.context().close();
});
