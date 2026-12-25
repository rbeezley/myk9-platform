import { expect, test, type Locator, type Page } from '@playwright/test';
import { TEST_USERS } from '../helpers/testUsers';
import { disposableClass, registerDisposableProofHooks } from './disposableClass';
import {
  evidence,
  expectDeviceQueueDrained,
  isolatedClient,
  judgeRow,
  queueSnapshot,
  rolePage,
  row,
  screenshot,
  setState,
  settledValue,
  type Client,
} from './showDayProof.helpers';

/**
 * MYK9-1787: the phone-width walk. A judge's ringside list and scoresheet, and the secretary's
 * Check-in desk, walked at 375 px in the disposable local stack, on the flows the owner's phone
 * testing kept finding broken after merge (MYK9-1761, 1762, 1778). `scripts/qa/phone-walk.ts`
 * names the paths whose PRs must have this walk green before the review gate is posted.
 *
 * Every assertion on a dog's state reads the database row, not the page: the page is what
 * was wrong in those issues.
 */
registerDisposableProofHooks();

const PHONE = { width: 375, height: 812 } as const;
const PHONE_390 = { width: 390, height: 844 } as const;

async function ringState(client: Client, id: string) {
  const { data, error } = await client
    .from('entries')
    .select('check_in_status,is_in_ring,is_scored,result_status,ring_entry_time')
    .eq('id', id)
    .single();
  if (error || !data) throw new Error('Local ring-state read failed: ' + error?.message);
  return data;
}

/** The page is the phone's width and nothing pushes it wider. */
async function expectFitsPhone(page: Page, stop: string) {
  const size = await page.evaluate(() => ({
    viewport: window.innerWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(size.viewport, `${stop}: the walk is not at phone width`).toBe(PHONE.width);
  expect(size.content, `${stop}: the page scrolls sideways`).toBeLessThanOrEqual(PHONE.width);
}

test('Ringside at 375 px: open, leave unscored, score, reset (MYK9-1762, MYK9-1778, MYK9-1779)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  const f = await disposableClass(client, 1);
  const path = `/at-show/${f.showId}/class/${f.classId}`;
  const judge = await rolePage(browser, 'JUDGE', path, PHONE);
  const page = judge.page;
  const card = judgeRow(page, 'Willow');

  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.getByTestId('check-in-indicator')).toHaveText(/Checked in/);
  await expectFitsPhone(page, 'entry list');
  await screenshot(page, info, 'phone-entry-list');

  // Opening and using browser Back leaves the dog checked in (MYK9-1779).
  const openSheet = () => card.getByRole('heading', { name: 'Willow', exact: true }).click();
  const actionBar = page.getByTestId('scoresheet-action-bar');
  await openSheet();
  await expect(page).toHaveURL(new RegExp(`/score/${f.willowId}`));
  await expect(actionBar).toBeVisible({ timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(card.getByTestId('check-in-indicator')).toHaveText(/Checked in/);
  await expect(card.getByText('Resume', { exact: true })).toHaveCount(0);
  const openedWithoutStarting = await ringState(client, f.willowId);
  expect(openedWithoutStarting).toMatchObject({
    check_in_status: 'checked-in',
    ring_entry_time: null,
  });

  // Starting the timer moves the dog into the ring.
  await openSheet();
  await expect(actionBar).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('timer-start').click();
  await expect
    .poll(() => ringState(client, f.willowId), { timeout: 30_000 })
    .toMatchObject({ check_in_status: 'in-ring', ring_entry_time: expect.any(String) });
  await expectFitsPhone(page, 'scoresheet');
  await screenshot(page, info, 'phone-scoresheet');

  // Leaving without a score puts the dog back where it was, with no ring time (MYK9-1762).
  await actionBar.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect
    .poll(() => ringState(client, f.willowId), { timeout: 30_000 })
    .toMatchObject({ check_in_status: 'checked-in', is_scored: false, ring_entry_time: null });
  await expect(card.getByTestId('check-in-indicator')).toHaveText(/Checked in/);
  await expect(card.getByText('Resume', { exact: true })).toHaveCount(0);
  const leftUnscored = await ringState(client, f.willowId);
  await screenshot(page, info, 'phone-left-unscored');

  // Score the dog: the result is saved and the dog is done.
  await card.getByRole('heading', { name: 'Willow', exact: true }).click();
  await expect(actionBar).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('result-Q').click();
  await page.getByRole('textbox', { name: /time$/i }).first().fill('01:02.03');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /Confirm & Submit/i }).click();
  await expect
    .poll(async () => (await row(client, f.willowId)).result_status, { timeout: 30_000 })
    .toBe('qualified');
  const scored = await ringState(client, f.willowId);
  // MYK9-2370: the server row shows the score as soon as the RPC commits, but the device only
  // takes the new version when it processes the reply. Reloading in that gap left the reset on the
  // old version, held behind a "scored two ways" notice (product gap: MYK9-2371).
  await expectDeviceQueueDrained(page);

  // Reset the score: the dog is unscored again and its ring time is gone (MYK9-1778).
  await page.goto(path);
  await page.getByRole('button', { name: /^Completed/ }).click();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expectFitsPhone(page, 'completed list');
  await card.getByTestId('reset-menu-button').click();
  await page.getByRole('menuitem', { name: 'Reset score' }).click();
  await page.getByTestId('reset-dialog-confirm').click();
  // MYK9-2206: both reset assertions sit inside the capture, so either failure leaves the server
  // row and the device's queue behind. Each read is collected on its own, and the original
  // failure is always the one rethrown.
  let afterReset: Awaited<ReturnType<typeof ringState>>;
  try {
    await expect
      .poll(() => ringState(client, f.willowId), { timeout: 30_000 })
      .toMatchObject({ is_scored: false, result_status: 'pending', ring_entry_time: null });
    afterReset = await ringState(client, f.willowId);
    expect(afterReset.check_in_status).not.toBe('in-ring');
  } catch (error) {
    const [server, device] = await Promise.allSettled([
      ringState(client, f.willowId),
      queueSnapshot(page),
    ]);
    await evidence(info, 'reset-failure-state', {
      server: settledValue(server),
      device: settledValue(device),
    }).catch(() => undefined);
    throw error;
  }
  expect(judge.nonLocalSocketUrls).toEqual([]);
  await screenshot(page, info, 'phone-after-reset');
  await evidence(info, 'phone-ringside-walk', {
    viewport: PHONE,
    entryId: f.willowId,
    openedWithoutStarting,
    leftUnscored,
    scored,
    afterReset,
  });
});

test('Scoresheet header at 390 px offline keeps the dog name on one line (MYK9-2383)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  const f = await disposableClass(client, 1);
  const judge = await rolePage(
    browser,
    'JUDGE',
    `/at-show/${f.showId}/class/${f.classId}`,
    PHONE_390
  );
  const page = judge.page;
  await expect(judgeRow(page, 'Willow')).toBeVisible({ timeout: 60_000 });
  await judgeRow(page, 'Willow').getByRole('heading', { name: 'Willow', exact: true }).click();
  await expect(page.getByTestId('scoresheet-action-bar')).toBeVisible({ timeout: 60_000 });
  const name = page.getByTestId('scoresheet-dog-name');
  const nameBox = () =>
    name.evaluate(el => ({
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(el).lineHeight),
      text: el.textContent,
    }));

  // No signal: the device is offline, so the header shows the offline icon.
  await judge.context.setOffline(true);
  const header = page.getByTestId('scoresheet-armband').locator('xpath=ancestor::header');
  await expect(header.getByRole('button', { name: 'Offline', exact: true })).toBeVisible();
  await screenshot(page, info, 'phone-390-scoresheet-offline');
  const offline = await nameBox();
  expect(offline.text).toBe('Willow');
  expect(offline.height, 'the dog name wraps onto more than one line').toBeLessThan(
    offline.lineHeight * 1.5
  );

  expect(judge.nonLocalSocketUrls).toEqual([]);
  await evidence(info, 'phone-390-offline-header', { viewport: PHONE_390, offline });
});

/** At phone width the desk is a list first: the search picks the one match and Enter opens it. */
async function openDeskExhibitor(search: Locator, dogName: string) {
  await search.fill(dogName);
  await search.press('Enter');
}

test('Check-in desk at 375 px: check in, clear a flagged pull, undo (MYK9-1787)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  const f = await disposableClass(client, 1);
  await setState(client, f.willowId, { check_in_status: 'no-status' });

  const secretary = await rolePage(
    browser,
    'SECRETARY',
    `/shows/${f.showId}/entries?tab=exceptions&exception=check-in&checkin=pending`,
    PHONE
  );
  const page = secretary.page;
  const search = page.getByRole('textbox', { name: 'Search name, dog, armband' });
  await expect(search).toBeVisible({ timeout: 60_000 });
  await openDeskExhibitor(search, 'Willow');
  const dog = page.getByRole('article', { name: 'Willow', exact: true });
  const checkIn = dog.getByRole('button', { name: /^Check in \d+ runs? today, Willow/ });
  await expect(checkIn).toBeVisible({ timeout: 60_000 });
  await expectFitsPhone(page, 'check-in desk');
  await screenshot(page, info, 'phone-check-in-desk');

  // The button covers every class the dog has waiting today; the walk's own entry is the proof.
  await checkIn.click();
  await expect
    .poll(async () => (await row(client, f.willowId)).check_in_status, { timeout: 30_000 })
    .toBe('checked-in');
  await expect(checkIn).toHaveCount(0);
  await expectFitsPhone(page, 'check-in desk, checked in');
  const checkedIn = await row(client, f.willowId);
  await screenshot(page, info, 'phone-check-in-desk-done');

  // Staff flag the dog as pulled while it is still entered. The desk shows the flag, and
  // clearing it puts the dog back to the status the flag replaced (MYK9-1757).
  await setState(client, f.willowId, { check_in_status: 'pulled' });
  await page.goto(`/shows/${f.showId}/entries?tab=exceptions&exception=check-in`);
  await expect(search).toBeVisible({ timeout: 60_000 });
  await openDeskExhibitor(search, 'Willow');
  const clearFlag = dog.getByRole('button', { name: /^Clear the pull flag for Willow, / });
  await expect(clearFlag).toBeVisible({ timeout: 60_000 });
  await expectFitsPhone(page, 'check-in desk, flagged pull');
  await screenshot(page, info, 'phone-check-in-desk-flagged');
  // The dog has other classes of the same name; the flag marks which row is the walk's own.
  const rows = dog.getByRole('listitem');
  const ownIndex = await rows.evaluateAll(items =>
    items.findIndex(item => item.querySelector('button[aria-label^="Clear the pull flag"]'))
  );
  expect(ownIndex).toBeGreaterThanOrEqual(0);
  const ownRow = rows.nth(ownIndex);
  await clearFlag.click();
  await expect
    .poll(async () => (await row(client, f.willowId)).check_in_status, { timeout: 30_000 })
    .toBe('checked-in');
  await expect(clearFlag).toHaveCount(0);
  const flagCleared = await row(client, f.willowId);

  // Undo the check-in from the dog's class row: the dog is waiting again.
  await ownRow.getByRole('button', { name: /^Change status for Willow, .*: Checked-in$/ }).click();
  const picker = page.getByRole('dialog');
  await expect(picker).toBeVisible();
  await expectFitsPhone(page, 'check-in desk, status picker');
  await picker.getByRole('button', { name: /^Not checked in/ }).click();
  await expect
    .poll(async () => (await row(client, f.willowId)).check_in_status, { timeout: 30_000 })
    .toBe('no-status');
  await expect(checkIn).toBeVisible({ timeout: 30_000 });
  await expectFitsPhone(page, 'check-in desk, check-in undone');
  expect(secretary.nonLocalSocketUrls).toEqual([]);
  await screenshot(page, info, 'phone-check-in-desk-undone');
  await evidence(info, 'phone-check-in-desk', {
    viewport: PHONE,
    entryId: f.willowId,
    checkedIn,
    flagCleared,
    afterUndo: await row(client, f.willowId),
  });
});

const WILLOW_DOG = 'dededede-0000-0000-0000-000000000041';
const DAY_LABEL = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}$/;

/** The desk's day label for a trial date, e.g. `Sun Dec 13` (the date is a plain calendar day). */
function dayLabelFor(trialDate: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(`${trialDate.slice(0, 10)}T12:00:00Z`))
    .replace(',', '');
}

test('Check-in desk status picker tells repeated classes apart by day and trial (MYK9-2978)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  // The seed gives Willow a "Container Novice A" on each of seven days, one trial a day, all at
  // the same time; the disposable class adds one more today. Same class name on every row.
  const f = await disposableClass(client, 1);
  const { data: trials, error: trialsError } = await client
    .from('trials')
    .select('name,date')
    .eq('show_id', f.showId)
    .is('deleted_at', null);
  if (trialsError || !trials?.length)
    throw new Error('Local trial read failed: ' + trialsError?.message);
  const trialByDay = new Map(trials.map(trial => [dayLabelFor(trial.date), trial.name]));
  const willowEntries = async () => {
    const { data, error } = await client
      .from('entries')
      .select('id,check_in_status,version')
      .eq('show_id', f.showId)
      .eq('dog_id', WILLOW_DOG)
      .is('deleted_at', null)
      .order('id');
    if (error || !data) throw new Error('Local entries read failed: ' + error?.message);
    return data;
  };
  const before = await willowEntries();

  const secretary = await rolePage(
    browser,
    'SECRETARY',
    `/shows/${f.showId}/entries?tab=exceptions&exception=check-in`,
    PHONE
  );
  const page = secretary.page;
  const search = page.getByRole('textbox', { name: 'Search name, dog, armband' });
  await expect(search).toBeVisible({ timeout: 60_000 });
  await openDeskExhibitor(search, 'Willow');
  const dog = page.getByRole('article', { name: 'Willow', exact: true });
  await dog.getByRole('button', { name: /^View all days/ }).click();
  const changeButtons = dog.getByRole('button', { name: /^Change status for Willow, / });
  // Scored entries (left by the specs that run before this one) get no status button, so wait
  // for the other days' rows themselves, not for a count of every entry.
  const dayButtons = dog.getByRole('button', {
    name: /^Change status for Willow, (Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2} · /,
  });
  await expect.poll(() => dayButtons.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  const names = await changeButtons.evaluateAll(items =>
    items.map(item => item.getAttribute('aria-label') ?? '')
  );
  const lineOf = (name: string) =>
    name.replace(/^Change status for Willow, /, '').replace(/: [^:]+$/, '');
  const otherDays = names.map(lineOf).filter(line => DAY_LABEL.test(line.split(' · ')[0] ?? ''));
  expect(new Set(otherDays).size, 'a day label repeats across rows').toBe(otherDays.length);
  expect(otherDays.length).toBeGreaterThanOrEqual(2);

  const dialogs: string[] = [];
  for (const line of [otherDays[0]!, otherDays[otherDays.length - 1]!]) {
    const [day] = line.split(' · ');
    const trialName = trialByDay.get(day!);
    expect(trialName, `no trial on ${day}`).toBeTruthy();
    // Both the row button and the picker name the day and the trial of this one class.
    expect(line).toContain(trialName!);
    // The accessible name is the line plus the status after a colon; click it by its full name.
    const buttonName = names.find(name => lineOf(name) === line)!;
    await dog.getByRole('button', { name: buttonName, exact: true }).click();
    const picker = page.getByRole('dialog');
    await expect(picker).toBeVisible();
    await expect(picker).toContainText(` · ${line}`);
    await expectFitsPhone(page, `status picker, ${day}`);
    await screenshot(page, info, `phone-picker-${day!.replace(/ /g, '-')}`);
    dialogs.push((await picker.textContent()) ?? '');
    // Dismissing without choosing changes nothing.
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
  }
  expect(dialogs[0], 'the two pickers read the same').not.toBe(dialogs[1]);
  expect(await willowEntries()).toEqual(before);
  expect(secretary.nonLocalSocketUrls).toEqual([]);
  await evidence(info, 'phone-picker-repeated-classes', { viewport: PHONE, names, dialogs });
});

/**
 * MYK9-3182: an unread announcement shows as a full-width strip under the ringside header, not a
 * control in the header row, so it cannot overflow a narrow phone. Walked at 320 and 375 px and
 * on a desktop width, on the class list, the entry list and the combined list.
 */
test('Unread announcement strip fits 320, 375 and desktop (MYK9-3182)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  const f = await disposableClass(client, 1);
  const { data: users, error: usersError } = await client.auth.admin.listUsers({ perPage: 200 });
  if (usersError) throw usersError;
  const author = users.users.find(u => u.email === TEST_USERS.SECRETARY?.email);
  if (!author) throw new Error('Secretary fixture user missing');
  const { data: note, error } = await client
    .from('show_announcements')
    .insert({
      show_id: f.showId,
      author_id: author.id,
      author_role: 'secretary',
      author_name: 'Secretary',
      title: 'Ring 2 starts at 9',
      content: 'Walk-through for Novice at 8:45.',
    })
    .select('id')
    .single();
  if (error || !note) throw new Error('Announcement seed failed: ' + error?.message);
  try {
    // The combined A/B list pairs this class with a second one of the same trial.
    const { data: other } = await client
      .from('classes')
      .select('id')
      .eq('trial_id', f.trialId)
      .neq('id', f.classId)
      .order('id')
      .is('deleted_at', null)
      .limit(1)
      .single();
    if (!other) throw new Error('No second class in the fixture trial for the combined list');
    const stops = [
      ['class-list', `/at-show/${f.showId}?view=all`],
      ['entry-list', `/at-show/${f.showId}/class/${f.classId}`],
      ['combined-list', `/at-show/${f.showId}/class/${f.classId}/${other.id}`],
    ] as const;
    for (const viewport of [{ width: 320, height: 640 }, PHONE, { width: 1366, height: 800 }]) {
      for (const [stop, path] of stops) {
        // An exhibitor with a dog today: the announcement store only loads for shows the
        // account has entries in (or manages), which a judge on this fixture does not.
        const exhibitor = await rolePage(browser, 'DEMO_EXHIBITOR', path, viewport);
        const page = exhibitor.page;
        const strip = page.getByTestId('ringside-unread-strip');
        await expect(strip, `${stop} at ${viewport.width}`).toBeVisible({ timeout: 60_000 });
        await expect(strip).toContainText(/^Messages and announcements\s*\(\d+\)$/);
        const box = await strip.boundingBox();
        expect(box!.height, `${stop} at ${viewport.width}: strip height`).toBeGreaterThanOrEqual(
          44
        );
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        const content = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(content, `${stop} at ${viewport.width}: page scrolls sideways`).toBeLessThanOrEqual(
          viewport.width
        );
        await screenshot(page, info, `unread-strip-${stop}-${viewport.width}`);
        await strip.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await exhibitor.context.close();
      }
    }
  } finally {
    await client.from('show_announcements').delete().eq('id', note.id);
  }
});
