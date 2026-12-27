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
 * Suite category: nightly (stateful, isolated target only, chromium project only).
 *
 * MYK9-2573, Phase 5 of docs/plan-class-change-requests.md, as three tests that each own a
 * disposable dog and entry on the seed's Heartland show:
 *
 *   A. The exhibitor asks from the show page and sees the waiting line; the secretary sees from, to,
 *      trial and reason in Class changes and Accepts; the exhibitor's card shows the new class.
 *   B. A request is put in place; the secretary Accepts and clicks Undo straight away (the Undo
 *      toast lasts 8 s, so nothing slow sits between); the exhibitor's card is back in the first
 *      class with the waiting line.
 *   C. A request is put in place; the secretary Declines with a reason and the exhibitor's card
 *      shows it. With entries closed and the show's first switch ON, "Change class..." shows on
 *      that card; changing ONLY the switch to off removes it from the same card.
 *
 * Setup and teardown use the service role against the LOCAL database only
 * (`getIsolatedAdminClient` refuses any other host). The tests skip unless the target is isolated
 * and the project is `chromium` (the CI config's only project), before anything is written. One
 * shared `afterAll` puts the show's close date and switch back and deletes every disposable dog
 * and entry, each restore on its own, even when a test fails. Only C touches the switch, and it
 * runs last.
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

/** What `request_own_entry_class_change` writes, put in place by the service role. */
async function putRequestInPlace(admin: SupabaseClient, entryId: string) {
  await must(
    'put the request in place',
    admin
      .from('entries')
      .update({
        entry_status: 'move-up-requested',
        move_up_requested: true,
        class_change_target_class_id: TO_CLASS_ID,
        class_change_reason: 'wrong_level',
        class_change_requested_at: new Date().toISOString(),
      })
      .eq('id', entryId)
      .select('id')
      .single()
  );
}

/**
 * The row's own button on the show page's My Entries tab: it opens the class's actions sheet. Its
 * name starts with the class and then the dog, so it is this dog's row and never another's.
 * Changing or leaving a class lives on the show page; My Shows links there (MYK9-3433 step 4b).
 */
const rowButton = (page: Page, dogName: string, className: string) =>
  page.getByRole('button', { name: new RegExp(`^${className}, ${dogName}(,|:)`) });

/** The show page's row for one class; an unresolved row fails the assertion that uses it. */
const classRow = (page: Page, dogName: string, className: string) =>
  page.locator('li').filter({ has: rowButton(page, dogName, className) });

/** Every class row of one dog on the show page. */
const dogRows = (page: Page, dogName: string) =>
  page.locator('li').filter({
    has: page.getByRole('button', { name: new RegExp(`^[^,]+, ${dogName}(,|:)`) }),
  });

/** Open the row's sheet and its "Change or leave this class" door. */
async function openDoor(page: Page, dogName: string, className: string) {
  await rowButton(page, dogName, className).click();
  await page
    .getByRole('button', {
      name: new RegExp(`^Change or leave this class: ${dogName}, ${className}`),
    })
    .click();
  // The door itself, by name: the class actions sheet it opens from is a dialog too.
  await expect(page.getByRole('dialog', { name: 'Change or leave this class' })).toBeVisible();
}

const waitingLine = `Change requested: ${TO_CLASS_NAME}. Waiting for the secretary.`;

/**
 * MYK9-2597: beside a long waiting line, the class name stays on one line and at least 12rem
 * wide (or the whole row, where the row is narrower), at desktop, tablet and phone widths. The
 * waiting line once took the whole width and left the name 0px wide, one letter per line.
 */
async function expectReadableClassName(page: Page, dogName: string, className: string) {
  // The button is the name's whole column (block, full width), as the My Shows name once was.
  const name = rowButton(page, dogName, className);
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await name.evaluate(el => {
      const style = getComputedStyle(el);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
      const row = el.closest('li')?.getBoundingClientRect().width ?? 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const rect = el.getBoundingClientRect();
      return {
        width: rect.width,
        lines: Math.round(rect.height / lineHeight),
        floor: Math.min(12 * rem, row),
        pageOverflows: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(box.lines, `${width}px: "${className}" on one line`).toBe(1);
    expect(box.width, `${width}px: "${className}" width`).toBeGreaterThanOrEqual(box.floor - 1);
    expect(box.pageOverflows, `${width}px: no sideways scroll`).toBe(false);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

/**
 * Reload the show page until the dog's row shows what the server now holds.
 *
 * Each attempt first waits for the dog's rows to be drawn: the demo exhibitor has hundreds of
 * entries here, and reloading a busy runner's half-drawn list only starts it over (MYK9-3637).
 */
const expectAfterReload = (page: Page, dogName: string, check: () => Promise<void>) =>
  expect(async () => {
    await page.reload();
    await expect(dogRows(page, dogName).first()).toBeVisible({ timeout: 45_000 });
    await check();
  }).toPass({ timeout: 90_000, intervals: [2_000] });

/** The secretary's Class changes card for one dog. */
const requestCard = (page: Page, dogName: string) =>
  page
    .locator('[data-testid="class-change-line"]')
    // CardContent is the one ancestor with the exact `p-4` class (`gap-4` also contains "p-4").
    .locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " p-4 ")][1]')
    .filter({ hasText: dogName });

const SECRETARY_PATH = `/shows/${SHOW_ID}/entries?tab=exceptions&exception=move-ups`;
/** The show page, which opens on its My Entries tab for an entered exhibitor. */
const EXHIBITOR_PATH = `/shows/${SHOW_ID}`;

/**
 * The card is on the secretary's list once the page has read it. A secretary's fresh browser has
 * never synced this show's entries, and the list waits only briefly for that first sync
 * (`refreshShowEntriesForRead`, 3 s). Runs 46500754341 and 46345449731 both ended on the
 * "Couldn't load class changes" card from that deadline on a busy runner. Since MYK9-2668 the tab
 * treats that first read as still loading and reads again by itself once the sync lands, so a
 * person never needs "Try again" here. The walk still presses it if it ever shows, but allows
 * 0 presses: the card appearing at all fails the walk, which proves the tab recovers on its own.
 */
const MAX_TRY_AGAIN_PRESSES = 0;
const TOO_MANY_PRESSES = 'pressed "Try again" more often than a person would';

async function expectRequestCard(page: Page, dogName: string) {
  let presses = 0;
  await expect(async () => {
    const tryAgain = page.getByRole('button', { name: 'Try again' });
    if (await tryAgain.isVisible()) {
      presses += 1;
      expect(presses, TOO_MANY_PRESSES).toBeLessThanOrEqual(MAX_TRY_AGAIN_PRESSES);
      await tryAgain.click();
    }
    await expect(requestCard(page, dogName)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000, intervals: [1_000] });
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

test.describe('Class change requests, exhibitor and secretary', () => {
  test.skip(
    !isIsolatedTarget(),
    'Stateful: writes entries and the show switches. Runs only against the isolated local target.'
  );
  test.describe.configure({ mode: 'serial' });
  // Two signed-in roles and a replicated sync each: well past the 30 s default.
  test.setTimeout(180_000);

  let admin: SupabaseClient;
  let original: ShowSwitches | null = null;
  const seeds: DisposableEntry[] = [];

  const seedDog = async (label: string) => {
    const entry = await seedDisposableEntry({
      showId: SHOW_ID,
      classId: FROM_CLASS_ID,
      templateEntryId: TEMPLATE_ENTRY_ID,
      label,
    });
    seeds.push(entry);
    return entry;
  };

  test.beforeAll(async () => {
    // Before anything is written: three browser projects would race over one shared show.
    test.skip(test.info().project.name !== 'chromium', 'Stateful shared fixture: chromium only.');
    admin = getIsolatedAdminClient();
    original = await must<ShowSwitches>(
      'read show switches',
      admin
        .from('shows')
        .select('entry_close_date, allow_class_changes_after_close')
        .eq('id', SHOW_ID)
        .single()
    );
  });

  test.afterAll(async () => {
    // Each restore is attempted on its own, so one failure never strands the others.
    const failures: string[] = [];
    if (original) {
      const { error } = await admin.from('shows').update(original).eq('id', SHOW_ID);
      if (error) failures.push(`restore show switches: ${error.message}`);
    }
    for (const seed of seeds) {
      try {
        // An accepted change adds a second entry for the dog; it goes before the dog does.
        const { error } = await admin
          .from('entries')
          .delete()
          .eq('dog_id', seed.dogId)
          .neq('id', seed.entryId);
        if (error) throw new Error(`delete moved entries: ${error.message}`);
        await cleanupDisposableEntry(seed);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (failures.length > 0) throw new Error(failures.join('; '));
  });

  test('A: the exhibitor asks, the secretary sees it and accepts, the card follows (MYK9-2573)', async ({
    browser,
  }) => {
    const entry = await seedDog('E2E CC Ask');
    const dogName = entry.callName;
    const exhibitor = await signedInPage(browser, signInAsExhibitor, EXHIBITOR_PATH);

    // MYK9-3365: the row opens a sheet whose "Change or leave this class" door offers Move to a
    // different class first.
    await expect(rowButton(exhibitor, dogName, FROM_CLASS_NAME)).toBeVisible({ timeout: 60_000 });
    await openDoor(exhibitor, dogName, FROM_CLASS_NAME);
    await exhibitor.getByRole('button', { name: /^Move to a different class/ }).click();
    const sheet = exhibitor.getByRole('dialog');
    await sheet.getByRole('radio', { name: new RegExp(`^${TO_CLASS_NAME}`) }).click();
    await sheet.getByRole('radio', { name: REASON_LABEL }).click();
    await sheet.getByRole('button', { name: /^Send/ }).click();
    await expect(classRow(exhibitor, dogName, FROM_CLASS_NAME)).toContainText(waitingLine, {
      timeout: 30_000,
    });
    await expectReadableClassName(exhibitor, dogName, FROM_CLASS_NAME);
    // The server holds the request; the entry has not moved.
    expect(await entryRow(admin, entry.entryId)).toMatchObject({
      class_id: FROM_CLASS_ID,
      entry_status: 'move-up-requested',
      class_change_target_class_id: TO_CLASS_ID,
      class_change_reason: 'wrong_level',
    });

    const secretary = await signedInPage(browser, signInAsSecretary, SECRETARY_PATH);
    const request = requestCard(secretary, dogName);
    await expectRequestCard(secretary, dogName);
    await expect(request.getByTestId('class-change-line')).toContainText(FROM_CLASS_NAME);
    await expect(request.getByTestId('class-change-line')).toContainText(TO_CLASS_NAME);
    await expect(request.getByTestId('class-change-target-facts')).toContainText(/^in .*Trial 2/);
    await expect(request).toContainText(/From .*Trial 1/);
    await expect(request).toContainText(REASON_LABEL);

    await request.getByRole('button', { name: 'Accept' }).click();
    // Accepting is the move-up machinery: the source is marked moved and a destination entry is
    // made in the class asked for.
    await expect
      .poll(() => liveEntries(admin, entry.dogId), { timeout: 30_000 })
      .toEqual([expect.objectContaining({ class_id: TO_CLASS_ID })]);
    expect(await entryRow(admin, entry.entryId)).toMatchObject({ entry_status: 'moved' });
    await expectAfterReload(exhibitor, dogName, async () => {
      await expect(classRow(exhibitor, dogName, TO_CLASS_NAME)).toBeVisible({ timeout: 20_000 });
      // Accepted: none of this dog's rows still says a change is waiting.
      await expect(dogRows(exhibitor, dogName).getByText(/^Change requested/)).toHaveCount(0);
    });
  });

  test('B: Accept then Undo straight away returns the request to waiting', async ({ browser }) => {
    const entry = await seedDog('E2E CC Undo');
    const dogName = entry.callName;
    await putRequestInPlace(admin, entry.entryId);

    const secretary = await signedInPage(browser, signInAsSecretary, SECRETARY_PATH);
    const request = requestCard(secretary, dogName);
    await expectRequestCard(secretary, dogName);
    await request.getByRole('button', { name: 'Accept' }).click();
    // The Undo toast lasts 8 s: click it at once, with no browser work in between.
    await secretary.getByRole('button', { name: 'Undo' }).click();

    // Owner decision (MYK9-2122): Undo puts the request back to waiting, not a plain entry.
    await expect
      .poll(() => liveEntries(admin, entry.dogId), { timeout: 30_000 })
      .toEqual([expect.objectContaining({ id: entry.entryId, class_id: FROM_CLASS_ID })]);
    expect(await entryRow(admin, entry.entryId)).toMatchObject({
      entry_status: 'move-up-requested',
      class_change_target_class_id: TO_CLASS_ID,
    });

    const exhibitor = await signedInPage(browser, signInAsExhibitor, EXHIBITOR_PATH);
    await expectAfterReload(exhibitor, dogName, async () => {
      // The replica says "Change requested." first; the class name comes from an online read
      // after the row is drawn. 5 s was too short on a busy runner (MYK9-2597 run).
      await expect(classRow(exhibitor, dogName, FROM_CLASS_NAME)).toContainText(waitingLine, {
        timeout: 20_000,
      });
    });
  });

  test('C: a decline keeps its reason; the first switch alone removes Change class', async ({
    browser,
  }) => {
    const entry = await seedDog('E2E CC Decline');
    const dogName = entry.callName;
    await putRequestInPlace(admin, entry.entryId);

    const secretary = await signedInPage(browser, signInAsSecretary, SECRETARY_PATH);
    const request = requestCard(secretary, dogName);
    await expectRequestCard(secretary, dogName);
    await request.getByRole('button', { name: 'Decline' }).click();
    const dialog = secretary.getByRole('dialog', { name: 'Decline class change' });
    await dialog.getByLabel('Reason (optional)').fill(DECLINE_REASON);
    await dialog.getByRole('button', { name: 'Decline', exact: true }).click();
    await expect(requestCard(secretary, dogName)).toHaveCount(0, { timeout: 30_000 });
    // The decline is a replicated write, so the server row follows the page.
    await expect
      .poll(() => entryRow(admin, entry.entryId), { timeout: 30_000 })
      .toMatchObject({
        class_id: FROM_CLASS_ID,
        entry_status: 'confirmed',
        special_requests: `Move-up denied: ${DECLINE_REASON}`,
      });

    const exhibitor = await signedInPage(browser, signInAsExhibitor, EXHIBITOR_PATH);
    const row = () => classRow(exhibitor, dogName, FROM_CLASS_NAME);
    // The door stays while the dog can still leave; only its Move choice follows the switch.
    const moveChoice = () =>
      exhibitor
        .getByRole('dialog', { name: 'Change or leave this class' })
        .getByRole('button', { name: /^Move to a different class/ });
    await expectAfterReload(exhibitor, dogName, async () => {
      await expect(row()).toContainText(`Class change declined: ${DECLINE_REASON}`, {
        timeout: 20_000,
      });
    });

    // Entries closed with the switch ON: this card still offers Change class...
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
    await expect(row()).toBeVisible({ timeout: 60_000 });
    await openDoor(exhibitor, dogName, FROM_CLASS_NAME);
    await expect(moveChoice()).toBeVisible();
    await exhibitor.keyboard.press('Escape');

    // ...and changing ONLY the switch removes it from the same, resolved row.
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
    await expect(row()).toBeVisible({ timeout: 60_000 });
    await openDoor(exhibitor, dogName, FROM_CLASS_NAME);
    await expect(moveChoice()).toHaveCount(0);
    await exhibitor.keyboard.press('Escape');
  });
});
