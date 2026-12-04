import { expect, test, type Browser, type Page } from '@playwright/test';
import { signInAsExhibitor, signInAsSecretary } from '../helpers/testUsers';
import {
  cleanupDisposableEntry,
  getIsolatedAdminClient,
  isIsolatedTarget,
  seedDisposableEntry,
  type DisposableEntry,
} from '../helpers/isolatedFixtures';

/**
 * Suite category: regression (isolated only).
 *
 * MYK9-2494 (the verifier gap left by MYK9-2477). A dog moved from Section A to Section B of a
 * combined A & B class must read, in Ringside's combined list, as ONE live entry in the run list
 * plus ONE "Moved to ..." row under "Not running". Before MYK9-2477 a move that was undone and made
 * again left a soft-deleted Section B entry in the replica, and the dog showed twice.
 *
 * Driven through the real secretary path: Show Desk row menu, Change class, then "Move back to"
 * (the undo) and Change class again. The adapter shape is covered by
 * `atShowDataAdapter.undoneMove.test.ts`; this is the browser check on the rendered list.
 *
 * MYK9-2762: the owning exhibitor's own device sees the same "Moved to" row. AtShowAccessGate
 * admits an exhibitor-only account on show day alone (MYK9-2548), so the fixture is today's
 * show-day fixture (MYK9-731: re-minted on every reseed, one trial per day from today, under the
 * Heartland club the demo secretary runs), never the demo show that runs 45 days out.
 *
 * Fixture: disposable, open Buried Novice A and B classes in today's show-day trial (it has no
 * A/B pair) and a disposable dog entered in A, copied from the demo exhibitor's Willow entry, so
 * exhibitor@ owns and handles it. Both are deleted afterwards.
 * It writes real rows, so it skips unless the target is the isolated stack.
 */

// The demo exhibitor's Willow, run 1 in every show-day fixture class. Her entry only lends its
// trial, handler and fee to the disposable entry; it is never moved, changed or cloned whole.
const WILLOW_DOG_ID = 'dededede-0000-0000-0000-000000000041';
const CLASS_A_LABEL = 'Buried Novice A';
const CLASS_B_LABEL = 'Buried Novice B';

test.describe.configure({ mode: 'serial' });
test.skip(!isIsolatedTarget(), 'writes real rows: isolated Supabase target only');

interface ShowDayFixture {
  showId: string;
  trialId: string;
  templateEntryId: string;
}

let showDay: ShowDayFixture | null = null;
let seed: DisposableEntry | null = null;
let classAId: string | null = null;
let classBId: string | null = null;

/**
 * Today's show-day trial and Willow's entry in it. Found by the fixture's id range (MYK9-731) and
 * the trial's own date in America/Chicago, the rule the fixture is minted by; never by name.
 */
async function findShowDayFixture(): Promise<ShowDayFixture> {
  const client = getIsolatedAdminClient();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date()
  );
  const { data: cls, error: classError } = await client
    .from('classes')
    .select('id, trial_id, trials!inner(show_id, date)')
    .gte('id', 'dededede-0000-0000-0731-000000000000')
    .lt('id', 'dededede-0000-0000-0732-000000000000')
    .eq('trials.date', today)
    .is('deleted_at', null)
    .limit(1)
    .single();
  if (classError || !cls) {
    throw new Error(`No show-day fixture class today: ${classError?.message ?? 'missing class'}`);
  }
  const { data: willow, error: entryError } = await client
    .from('entries')
    .select('id')
    .eq('class_id', cls.id)
    .eq('dog_id', WILLOW_DOG_ID)
    .is('deleted_at', null)
    .single();
  if (entryError || !willow) {
    throw new Error(`No Willow entry in today's fixture: ${entryError?.message ?? 'missing'}`);
  }
  const trial = cls.trials as unknown as { show_id: string };
  return { showId: trial.show_id, trialId: cls.trial_id as string, templateEntryId: willow.id };
}

/** Two open, empty classes with explicit fields; never a clone of the finalized results fixture. */
async function seedSections(trialId: string): Promise<{ a: string; b: string }> {
  const client = getIsolatedAdminClient();
  const row = (section: 'A' | 'B') => ({
    trial_id: trialId,
    name: `Buried Novice ${section}`,
    element: 'Buried',
    level: 'Novice',
    section,
    entry_fee: 30,
    status: 'upcoming',
    time_limit_seconds: 120,
    num_hides: 1,
    num_areas: 1,
    has_blank: false,
    timer_mode: 'single',
    hides_known: true,
    display_order: section === 'A' ? 91 : 92,
  });
  const { data, error } = await client
    .from('classes')
    .insert([row('A'), row('B')])
    .select('id, section');
  if (error || !data || data.length !== 2) {
    throw new Error(`Could not seed Buried Novice A and B: ${error?.message ?? 'missing classes'}`);
  }
  const idFor = (section: string) => data.find(c => c.section === section)?.id as string;
  return { a: idFor('A'), b: idFor('B') };
}

test.beforeEach(async () => {
  showDay = await findShowDayFixture();
  const classes = await seedSections(showDay.trialId);
  classAId = classes.a;
  classBId = classes.b;
  seed = await seedDisposableEntry({
    showId: showDay.showId,
    classId: classes.a,
    templateEntryId: showDay.templateEntryId,
    label: 'Section Move',
  });
});

test.afterEach(async () => {
  const current = seed;
  const classIds = [classAId, classBId].filter((id): id is string => id !== null);
  seed = null;
  classAId = null;
  classBId = null;
  const client = getIsolatedAdminClient();
  if (current) {
    // A move leaves several entry rows for the one dog (moved, live, soft-deleted).
    await client.from('entries').delete().eq('dog_id', current.dogId);
    await cleanupDisposableEntry(current);
  }
  if (classIds.length > 0) await client.from('classes').delete().in('id', classIds);
});

/** The seeded fixture, or a clear failure when beforeEach did not finish. */
function seeded() {
  if (!showDay || !seed || !classAId || !classBId) throw new Error('fixture was not seeded');
  return { showId: showDay.showId, classAId, classBId, ...seed };
}

/** Show Desk: the dog's row menu in the focused class, Change class, then `confirm` the dialog. */
async function openChangeClass(page: Page, showId: string, classId: string, callName: string) {
  await page.goto(`/shows/${showId}?focus=${classId}`);
  const rowMenu = page.getByRole('button', {
    name: new RegExp(`^Actions for .*${callName}`),
  });
  await expect(rowMenu).toBeVisible({ timeout: 30_000 });
  await rowMenu.click();
  await page.getByRole('menuitem', { name: 'Change class' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/^Current class: /)).toBeVisible();
  return dialog;
}

async function moveAToB(page: Page, showId: string, classAId: string, callName: string) {
  const dialog = await openChangeClass(page, showId, classAId, callName);
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: new RegExp(`^${CLASS_B_LABEL}`) }).click();
  await dialog.getByRole('button', { name: 'Change class', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

async function moveBackToA(page: Page, showId: string, classBClassId: string, callName: string) {
  const dialog = await openChangeClass(page, showId, classBClassId, callName);
  await dialog.getByRole('button', { name: new RegExp(`^Move back to ${CLASS_A_LABEL}`) }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

function combinedListPath(showId: string, classAClassId: string, classBClassId: string) {
  return `/at-show/${showId}/class/${classAClassId}/${classBClassId}`;
}

/** The open Not running group holds the old entry once, as "Moved to Buried Novice B". */
async function expectMovedFromRow(page: Page, callName: string) {
  const notRunning = page.locator('details').filter({ hasText: /Not running \(/ });
  await expect(notRunning.getByText('Not running (1)')).toBeVisible({ timeout: 30_000 });

  // Collapsed by design (the judge's thumb lands on the next dog); open it to read the row.
  await notRunning.getByText('Not running (1)').click();
  const oldRows = notRunning.getByTestId('dog-card').filter({ hasText: callName });
  await expect(oldRows).toHaveCount(1);
  // Visible, not just present: a disclosure that stayed shut still holds the card in the DOM.
  const movedLabel = oldRows.getByText(`Moved to ${CLASS_B_LABEL}`);
  await expect(movedLabel).toHaveCount(1);
  await expect(movedLabel).toBeVisible();
  await expect(page.getByText(/Moved to /)).toHaveCount(1);
}

/** Ringside's combined list: the dog is in the run list once and under Not running once. */
async function expectCombinedList(
  page: Page,
  showId: string,
  classAClassId: string,
  classBClassId: string,
  callName: string
) {
  await page.goto(combinedListPath(showId, classAClassId, classBClassId));
  await expectMovedFromRow(page, callName);

  // The live entry: exactly one card for the dog outside the Not running group.
  const allCards = page.getByTestId('dog-card').filter({ hasText: callName });
  await expect(allCards).toHaveCount(2);
  const liveCards = page
    .locator('[data-testid="dog-card"]:not(details *)')
    .filter({ hasText: callName });
  await expect(liveCards).toHaveCount(1);
}

/** A second device, signed in as the demo exhibitor who owns and handles the disposable dog. */
async function openAsOwner(browser: Browser, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAsExhibitor(page, path);
  await page.goto(path);
  return { context, page };
}

test('combined A & B: after a section move the live entry shows once and only the old one is Not running', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { showId, classAId, classBId, callName } = seeded();

  await signInAsSecretary(page, `/shows/${showId}?focus=${classAId}`);
  await moveAToB(page, showId, classAId, callName);
  await expectCombinedList(page, showId, classAId, classBId, callName);
});

// MYK9-2762 (the verifier gap left by MYK9-2548): the owner's device, not the secretary's. Today's
// show-day trial is what lets AtShowAccessGate admit an exhibitor-only account at all; the view
// sends the owner the moved-from row (`is_own_entry`), and nothing in Ringside hides it by role.
test('combined A & B: the owning exhibitor sees the moved-from entry once under Not running', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const { showId, classAId, classBId, callName } = seeded();

  await signInAsSecretary(page, `/shows/${showId}?focus=${classAId}`);
  await moveAToB(page, showId, classAId, callName);

  const owner = await openAsOwner(browser, combinedListPath(showId, classAId, classBId));
  try {
    await expectMovedFromRow(owner.page, callName);
  } finally {
    await owner.context.close();
  }
});

// One device. A second device that already held the entry before the undo is not covered: no seeded
// account both receives the soft-deleted row and held the entry on a device before the undo
// (MYK9-2494, owner decision 2026-11-28). The owner's device after a single move is the test above.
test('combined A & B: after a move is undone and made again the live entry shows once and only the old one is Not running', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { showId, classAId, classBId, callName, dogId } = seeded();

  await signInAsSecretary(page, `/shows/${showId}?focus=${classAId}`);
  await moveAToB(page, showId, classAId, callName);
  await moveBackToA(page, showId, classBId, callName);
  await moveAToB(page, showId, classAId, callName);

  // The undo must really have left a soft-deleted Section B row, or this proves nothing.
  const { data: rows, error } = await getIsolatedAdminClient()
    .from('entries')
    .select('id, deleted_at')
    .eq('dog_id', dogId)
    .eq('class_id', classBId);
  expect(error).toBeNull();
  expect(rows?.filter(row => row.deleted_at !== null).length).toBeGreaterThanOrEqual(1);
  expect(rows?.filter(row => row.deleted_at === null)).toHaveLength(1);

  await expectCombinedList(page, showId, classAId, classBId, callName);
});
