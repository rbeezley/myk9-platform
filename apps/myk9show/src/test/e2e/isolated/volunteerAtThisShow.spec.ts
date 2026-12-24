import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { LIVE_SECRETARY_SHOW_ID, LIVE_SECRETARY_SHOW_NAME } from '../uat/shared/seededShows';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { TEST_USERS, signInAsExhibitor, signInAsSecretary } from '../helpers/testUsers';

/**
 * Suite category: regression (isolated only).
 *
 * MYK9-2892 (verifier follow-up to MYK9-2331, PRs 5026 and 5040): "Volunteer at this show" in a
 * real browser. Unit tests (`VolunteerOfferBar.test.tsx`) and SQL tests
 * (`myk9_2331_volunteer_self_offer_test.sql`) already cover the pieces; this walks the page.
 *
 *   1. Signed out, the button is a link to `/sign-in?returnTo=<this show page>`.
 *   2. Signed in as the demo exhibitor, who has an entry in the show, the entered view offers it
 *      in the header's menu (MYK9-3462).
 *   3. Signed in as the exhibitor, a show with no entry from them (the public view) offers it too.
 *   4. One tap offers; the secretary's volunteer list then shows the name with `(offered)`; the
 *      exhibitor takes the offer back and the secretary's list drops the name.
 *   5. A published show whose last day, in the show's time zone, was yesterday does not show
 *      the button at phone (390x844) and desktop (1366x768) widths, signed out or signed in.
 *
 * Fixture: the seeded Heartland show (published, in the future) for the open cases; for the ended
 * case a disposable show cloned from it with its dates moved to yesterday (deleted afterwards).
 * The spec's own volunteer rows are removed before and after. Writes real rows, so it skips
 * unless the target is the isolated stack.
 */

const OPEN_SHOW_ID = LIVE_SECRETARY_SHOW_ID;
// The seeded UKC trial: the demo exhibitor has no entry in it, so it renders the public view.
const PUBLIC_VIEW_SHOW_ID = 'dededede-0000-0000-0000-000000000011';
const OFFER = 'Volunteer at this show';
const exhibitor = TEST_USERS.DEMO_EXHIBITOR;
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 768 },
] as const;

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!isIsolatedTarget(), 'writes real rows: isolated Supabase target only');
test.skip(!exhibitor.email || !exhibitor.password, 'Requires the demo exhibitor credentials');

let endedShowId: string | null = null;
let endedShowName = '';

/** Yesterday's calendar day in the zone the seeded shows use (the show-day fixture's zone). */
function yesterdayInChicago(): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date()
  );
  const [year, month, day] = today.split('-').map(Number);
  const previous = new Date(Date.UTC(year as number, (month as number) - 1, (day as number) - 1));
  return previous.toISOString().slice(0, 10);
}

async function exhibitorPersonIds(): Promise<string[]> {
  const { data, error } = await getIsolatedAdminClient()
    .from('people')
    .select('id')
    .eq('email', exhibitor.email)
    .is('deleted_at', null);
  if (error) throw new Error(`Could not read the exhibitor person: ${error.message}`);
  return (data ?? []).map(person => person.id);
}

/** Removes every volunteer row the demo exhibitor's person holds on the shows this spec uses. */
async function clearExhibitorOffers(showIds: string[]): Promise<void> {
  const client = getIsolatedAdminClient();
  const personIds = await exhibitorPersonIds();
  if (personIds.length === 0) return;
  const { error: deleteError } = await client
    .from('volunteers')
    .delete()
    .in('show_id', showIds)
    .in('person_id', personIds)
    .eq('self_offered', true);
  if (deleteError) throw new Error(`Could not clear offers: ${deleteError.message}`);
}

/** How many self-offered volunteer rows the demo exhibitor's person holds on a show. */
async function countSelfOffers(showId: string): Promise<number> {
  const client = getIsolatedAdminClient();
  const personIds = await exhibitorPersonIds();
  const { count, error: countError } = await client
    .from('volunteers')
    .select('id', { count: 'exact', head: true })
    .eq('show_id', showId)
    .eq('self_offered', true)
    .in('person_id', personIds);
  if (countError) throw new Error(`Could not count offers: ${countError.message}`);
  return count ?? 0;
}

async function createEndedShow(): Promise<{ id: string; name: string }> {
  const client = getIsolatedAdminClient();
  const { data: source, error } = await client
    .from('shows')
    .select('*')
    .eq('id', OPEN_SHOW_ID)
    .single();
  if (error || !source) throw new Error(`Could not read the seeded show: ${error?.message}`);
  const { data: visibility, error: visibilityError } = await client
    .from('show_visibility_settings')
    .select('*')
    .eq('show_id', OPEN_SHOW_ID)
    .maybeSingle();
  if (visibilityError) throw visibilityError;

  const id = randomUUID();
  const name = `Ended Volunteer Walk ${id.slice(0, 8)}`;
  const last = `${yesterdayInChicago()}T00:00:00+00:00`;
  const { error: insertError } = await client.from('shows').insert({
    ...source,
    id,
    name,
    status: 'published',
    start_date: last,
    end_date: last,
    entry_open_date: last,
    entry_close_date: last,
    results_released_at: null,
    published_premium_at: null,
    published_premium_path: null,
    published_premium_url: null,
    published_premium_version: null,
    premium_publish_version: 0,
    version: 1,
  });
  if (insertError) throw new Error(`Could not create the ended show: ${insertError.message}`);
  // Recorded at once so a later setup failure still lets afterAll delete the show.
  endedShowId = id;
  if (visibility) {
    const { error: visibilityInsertError } = await client
      .from('show_visibility_settings')
      .insert({ ...visibility, show_id: id });
    if (visibilityInsertError) throw visibilityInsertError;
  }
  return { id, name };
}

/** The entered view keeps the offer in the show header's menu (MYK9-3462). */
async function openShowMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Show actions for/ }).click({ timeout: 30_000 });
}

/** The first copy of `text` that is on screen; a show name also sits in hidden page chrome. */
function visibleText(page: Page, text: string) {
  return page.getByText(text).locator('visible=true').first();
}

async function openShow(page: Page, showId: string, name?: string): Promise<void> {
  await page.goto(`/shows/${showId}`, { waitUntil: 'commit', timeout: 60_000 });
  if (name) await expect(visibleText(page, name)).toBeVisible({ timeout: 30_000 });
}

test.beforeAll(async () => {
  await clearExhibitorOffers([OPEN_SHOW_ID, PUBLIC_VIEW_SHOW_ID]);
  const ended = await createEndedShow();
  endedShowName = ended.name;
});

test.afterAll(async () => {
  await clearExhibitorOffers([OPEN_SHOW_ID, PUBLIC_VIEW_SHOW_ID]);
  if (!endedShowId) return;
  const client = getIsolatedAdminClient();
  for (const [table, column] of [
    ['show_visibility_settings', 'show_id'],
    ['volunteers', 'show_id'],
    ['shows', 'id'],
  ] as const) {
    const { error } = await client.from(table).delete().eq(column, endedShowId);
    if (error) throw new Error(`Could not delete the ended show's ${table}: ${error.message}`);
  }
});

test('signed out, the button leads to sign-in and back to this show', async ({ page }) => {
  await page.context().clearCookies();
  await openShow(page, OPEN_SHOW_ID, LIVE_SECRETARY_SHOW_NAME);

  const link = page.getByRole('link', { name: OFFER });
  await expect(link).toBeVisible({ timeout: 30_000 });
  // MYK9-3493: not under the app's fixed header. Measured at the top of the page, before the
  // click below, which scrolls first and would hide it.
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    await link.evaluate(element => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 2));
    })
  ).toBe(true);
  await link.click();

  await page.waitForURL(
    url =>
      url.pathname === '/sign-in' && url.searchParams.get('returnTo') === `/shows/${OPEN_SHOW_ID}`,
    { timeout: 30_000 }
  );
});

test('signed in, a show the exhibitor has not entered offers the button', async ({ page }) => {
  await signInAsExhibitor(page, `/shows/${PUBLIC_VIEW_SHOW_ID}`);
  await expect(page.getByRole('button', { name: OFFER })).toBeVisible({ timeout: 30_000 });
});

test('offer, secretary sees (offered), take it back, secretary no longer sees it', async ({
  browser,
  page,
}) => {
  await signInAsExhibitor(page, `/shows/${OPEN_SHOW_ID}`);
  await openShowMenu(page);
  await page.getByRole('menuitem', { name: OFFER }).click();
  await expect(page.getByText('You offered to volunteer.')).toBeVisible({ timeout: 30_000 });

  const secretaryContext = await browser.newContext();
  try {
    const secretaryPage = await secretaryContext.newPage();
    await signInAsSecretary(secretaryPage, `/secretary/volunteers?showId=${OPEN_SHOW_ID}`);
    const offered = secretaryPage.getByRole('button', { name: /\(offered\)/ });
    await expect(offered).toHaveCount(1, { timeout: 30_000 });

    await openShowMenu(page);
    await page.getByRole('menuitem', { name: 'Take back my offer' }).click();
    await expect(page.getByText('You offered to volunteer.')).toHaveCount(0, { timeout: 30_000 });

    // The database is the authority that the offer is gone; the secretary's page is then reloaded
    // and read only after the page has loaded its lists (General Duties renders once they have).
    await expect.poll(() => countSelfOffers(OPEN_SHOW_ID), { timeout: 30_000 }).toBe(0);
    await secretaryPage.reload({ waitUntil: 'commit' });
    await expect(secretaryPage.getByRole('heading', { name: 'General Duties' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(secretaryPage.getByRole('button', { name: /\(offered\)/ })).toHaveCount(0);
  } finally {
    await secretaryContext.close();
  }
});

for (const viewport of VIEWPORTS) {
  test(`a show that ended yesterday hides the button at ${viewport.name} width`, async ({
    page,
  }) => {
    if (!endedShowId) throw new Error('the ended show was not created');
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    // Signed out: the show page itself loads, and offers nothing.
    await page.context().clearCookies();
    await openShow(page, endedShowId, endedShowName);
    await expect(page.getByText(OFFER)).toHaveCount(0);

    // Signed in: the same. The page gates the bar on the show's dates, so the bar never mounts
    // and no offer-status read starts; if the gate regressed, the read would be sent as soon as
    // the show renders. Watching the request keeps this from passing before the bar appears.
    let offerStatusReads = 0;
    page.on('request', request => {
      if (request.url().includes('/rpc/volunteer_offer_status')) offerStatusReads += 1;
    });
    await signInAsExhibitor(page, `/shows/${endedShowId}`);
    await expect(visibleText(page, endedShowName)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1_500);
    expect(offerStatusReads).toBe(0);
    await expect(page.getByText(OFFER)).toHaveCount(0);
  });
}
