import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  captureRestAuth,
  DATA_REQUIRED,
  dataAbsent,
  requireRead,
  type RestAuth,
} from '../helpers/liveCanary';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';
import { installBrowserDiagnostics } from '../shared/browserDiagnostics';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';

/**
 * Suite category: nightly (stateful, seeded Playwright Regression only).
 *
 * MYK9-1031, plan-results-tab-redesign Phase 7 (class steps on Show Desk since MYK9-2693): ONE secretary journey through a finished class and the Finish page on
 * the show-day fixture show (`seed_demo_restore_show_day_fixture`, MYK9-731):
 *
 *   scored class -> checked and released with one tap -> hidden and released again -> results sheet and result labels printed -> judge
 *   initialed -> reload reads released + initialed.
 *
 * Why seeded-only: every step writes (scores, the check, Release, the print records, the judge's
 * initials). `test.skip` unless MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true, which only the isolated
 * Supabase target sets (`scripts/qa/run-playwright-regression.sh`), and the shared-staging write
 * guard stays installed as a second net. The fixture show has exactly one class per day, so that
 * class IS the secretary's whole judge-day, which is what lets one spec reach the sign-off.
 *
 * The fixture ships UNSCORED (Willow run 1, Cooper run 2), so the journey scores both dogs from
 * paper first. The scores, the check, the release and the initials are not undone at the end: the
 * isolated target is rebuilt per Nightly run (`qa:isolated-e2e:reset`), so the reset is the
 * restore. Re-running against an already-used local database will fail at the first step the
 * previous run already completed; reseed it.
 *
 * Each phase is a `test.step`, so a red run names the phase that broke.
 */

const CLASS_NAME = 'Container Novice A';
const FIXTURE_TIME_ZONE = 'America/Chicago';
const PHONE = { width: 375, height: 812 } as const;
// Every row the fixture function mints starts with this id prefix (MYK9-731).
const FIXTURE_ID_FLOOR = 'dededede-0000-0000-0731-000000000000';
const FIXTURE_ID_CEILING = 'dededede-0000-0000-0731-ffffffffffff';

interface FixtureClassRow {
  id: string;
  trial_id: string;
  trials: { show_id: string; date: string };
}

function todayInFixtureZone(): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: FIXTURE_TIME_ZONE }).format(new Date());
}

async function findFixtureClass(page: Page, auth: RestAuth, today: string) {
  const shows = await requireRead<{ id: string }>(
    page,
    auth,
    `shows?select=id&id=gte.${FIXTURE_ID_FLOOR}&id=lte.${FIXTURE_ID_CEILING}&order=start_date.desc&limit=5`
  );
  const showIds = shows.map(show => show.id);
  if (showIds.length === 0)
    dataAbsent('no show-day fixture show (id prefix dededede-0000-0000-0731-)');
  const classes = await requireRead<FixtureClassRow>(
    page,
    auth,
    `classes?select=id,trial_id,trials!inner(show_id,date)&trials.show_id=in.(${showIds.join(',')})&trials.date=eq.${today}&name=eq.${encodeURIComponent(CLASS_NAME)}&limit=1`
  );
  const target = classes[0];
  if (!target) dataAbsent(`the fixture has no ${CLASS_NAME} dated ${today} (${FIXTURE_TIME_ZONE})`);
  return { showId: target.trials.show_id, classId: target.id, trialId: target.trial_id };
}

/**
 * Paper-score both fixture dogs Qualified, unless a previous run already scored the class.
 *
 * A direct cold load of the paper page, deliberately, with no warm-up and no reload: the page
 * syncs the show's entries itself and lists dogs that reach the replica after mount, never a
 * never-synced "0 of 0 scored" (MYK9-1130).
 */
async function scoreFromPaper(page: Page, classId: string) {
  await page.goto(`/scoring/classes/${classId}/entries?mode=split`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { name: CLASS_NAME })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('button', { name: /Willow/ })).toBeVisible({ timeout: 45_000 });

  if (await page.getByText('2 of 2 scored').first().isVisible()) return;

  for (const dog of ['Willow', 'Cooper']) {
    const row = page.getByRole('button', { name: new RegExp(dog) });
    await row.click();
    const qualified = page.locator('button[aria-label="Q"]').filter({ hasText: 'Qualified' });
    await expect(qualified).toBeVisible();
    await qualified.click();
    const time = page.getByLabel('Search Time');
    await expect(time).toBeVisible();
    await time.fill(dog === 'Willow' ? '4231' : '5107');
    const saveNext = page.getByRole('button', { name: 'Save & Next' });
    await expect(saveNext).toBeEnabled();
    await saveNext.click();
    await expect(row).toContainText('Q', { timeout: 20_000 });
  }
  await expect(page.getByText('2 of 2 scored').first()).toBeVisible({ timeout: 20_000 });
}

/**
 * Print one of the class's sheets from its report and record it as printed. MYK9-2693: Show Desk
 * prints in its own panel, so this goes to the report by its address, the one the panel's Print
 * button reaches too, and records the print there.
 */
async function printFromReport(page: Page, reportUrl: string, reportId: string) {
  // MYK9-1215: the bottom-right toasts ("Scores checked", "Results posted") dock over the
  // page's buttons at 1280x720. A click that lands as they shift hits the toast, which
  // hover-pauses and expands the stack, so the button never fires and the toasts never leave.
  // Click only once clear, with the pointer parked off the stack first: a hovered stack pauses
  // its own timers.
  await page.goto(reportUrl, { waitUntil: 'domcontentloaded' });
  await page.mouse.move(0, 0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`/reports\\?.*report=${reportId}`));
  const printButton = page.getByRole('button', { name: 'Print', exact: true });
  await expect(printButton).toBeVisible({ timeout: 30_000 });
  // The preview builds asynchronously; Print answers "Still building the preview" until then.
  await expect(async () => {
    await printButton.click();
    await expect(page.getByText('Print dialog opened.').first()).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const markPrinted = page.getByRole('button', { name: 'Mark printed' });
  await expect(markPrinted).toBeVisible();
  await markPrinted.click();
  await expect(page.getByText('Marked as printed.').first()).toBeVisible({ timeout: 15_000 });
}

/**
 * A paperwork row of the class's print records on Show Desk, found by its label: the smallest
 * block holding both the label and the row's print line ("Printed ..." or "Not confirmed printed").
 */
function paperworkRow(page: Page, label: string): Locator {
  return page
    .locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ hasText: /Printed |Not confirmed printed/ })
    .last();
}

/** The class's print records are folded under a summary; open them. */
async function openPrintRecords(page: Page) {
  const summary = page.locator('summary').filter({ hasText: /print records/i });
  if (
    !(await page
      .locator('details[open] > summary')
      .filter({ hasText: /print records/i })
      .count())
  ) {
    await summary.first().click();
  }
}

/** Errors a lazy route's import throws when its chunk could not be fetched. */
const CHUNK_LOAD_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i;

/**
 * Open `url` and wait for `ready`. Nightly 38606805596 (MYK9-1161) showed the lazy-route
 * "Failed to load component" boundary on this step instead of the Classes list. That boundary
 * catches any route error, not only a failed chunk fetch, so a reload is earned only when the
 * error it records (`data-boundary-error`) is a chunk-load failure, which is what its own
 * "Reload Page" fixes. Any other error fails the step with the error text: a crash at 375px is
 * a finding, not a flake.
 */
async function gotoReadyOrChunkReload(page: Page, url: string, ready: Locator) {
  const boundary = page.locator('[data-boundary-error]');
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  for (let reloads = 0; ; reloads += 1) {
    await expect(ready.or(boundary).first()).toBeVisible({ timeout: 30_000 });
    if (await ready.isVisible()) return;
    const error = (await boundary.first().getAttribute('data-boundary-error')) ?? '';
    if (!CHUNK_LOAD_ERROR.test(error) || reloads >= 2) {
      throw new Error(`Route error boundary instead of the page at ${url}: ${error}`);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
}

test.describe('Results tab: scored -> verified -> released -> printed -> initialed', () => {
  // MYK9-1114: attaches console/network/toast text on failure (traces are not uploaded).
  installBrowserDiagnostics(test);

  test.skip(
    !DATA_REQUIRED,
    'Stateful: writes scores, the paper check, a release, print records and judge initials. ' +
      'Runs only on the seeded isolated Playwright Regression target.'
  );

  test('a secretary takes the fixture class from scores to a signed-off class (MYK9-1031)', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // A second net behind the DATA_REQUIRED skip: nothing here may reach shared staging.
    await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
    // The system print dialog is not testable; stub it in every frame (the report prints from an
    // iframe) so a headed run never stops on it. The app's own "Print dialog opened." toast and
    // the recorded print are what this spec asserts.
    await page.addInitScript(() => {
      window.print = () => undefined;
    });

    const capture = captureRestAuth(page);
    let showId = '';
    let classId = '';
    let trialId = '';
    // MYK9-2693: a finished class is checked, posted and printed on Show Desk, opened on its day
    // with the class in focus; the Finish page keeps the judge's initials and Submit and Close.
    let deskUrl = '';
    let finishUrl = '';
    const scores = page.getByRole('region', { name: /scores$/ });
    const bar = page.getByTestId('focused-class-results-bar');
    const postButton = bar.getByRole('button', { name: 'Post and print results' });
    const hideButton = bar.getByRole('button', { name: 'Hide results' });
    // The seed gives the same judge several days, so the row is today's: the fixture class's
    // whole day.
    const today = todayInFixtureZone();
    const signOff = page.locator(`section#judge-days li[data-judge-day="${today}"]`);

    await test.step('1. sign in and find the fixture class', async () => {
      await signInAsSecretary(page);
      ({ showId, classId, trialId } = await findFixtureClass(page, await capture.get(), today));
      deskUrl = `/shows/${encodeURIComponent(showId)}?day=${today}&focus=${encodeURIComponent(classId)}`;
      finishUrl = `/shows/${encodeURIComponent(showId)}/results`;
    });

    await test.step('2. score both dogs from paper', async () => {
      await scoreFromPaper(page, classId);
    });

    await test.step('3. open the class on Show Desk once the server has completed it', async () => {
      // Scoring the last dog completes the class on the server (refresh_class_scoring_state; every
      // fixture class is status_source 'derived'). Until the completion reaches this device Show
      // Desk asks for it to be marked complete; completing it by hand from the stale row
      // collides with the server's own completion ("This record was changed elsewhere"), which
      // leaves the class row unsynced. So wait for the sync; each load re-reads the show's classes.
      //
      // MYK9-2536: it also waits for the entry results. Leaving Overview mid-sync left this
      // device's results behind the server's, and Post, which sends a fingerprint of the
      // results on screen, was refused (MK015). The placements are the server's own
      // (calculated once the class is fully scored) and part of that fingerprint, so a Place
      // column filled for both dogs means the device holds the server's results; a load that
      // did not get them is retried by reloading.
      await expect(async () => {
        await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
        await expect(postButton).toBeVisible({ timeout: 10_000 });
        for (const dog of ['Willow', 'Cooper']) {
          const place = scores.getByRole('row').filter({ hasText: dog }).getByRole('cell').first();
          await expect(
            place,
            `MYK9-2536: ${dog} has no placement on this device yet, so its results are behind the server's`
          ).toHaveText(/^\d/, { timeout: 30_000 });
        }
      }).toPass({ timeout: 120_000 });
    });

    await test.step('4. post the results with one tap (the check is saved first)', async () => {
      // No per-dog ticks: one tap saves the check and posts.
      await expect(scores.getByRole('checkbox')).toHaveCount(0);
      await expect(postButton).toBeEnabled({ timeout: 20_000 });
      await postButton.click();
      await expect(page.getByText('Results posted').first()).toBeVisible({ timeout: 20_000 });
      // The class's print panel opens on the results sheet once the post went through.
      await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeVisible({
        timeout: 30_000,
      });
      // MYK9-1217: the stack of toasts stays fully on screen (never over the header). Their
      // clearance above the bar is pinned by FocusedClassResults.test.tsx on rendered boxes.
      const toasts = page.locator('[data-sonner-toast]');
      await expect(toasts.first()).toBeVisible();
      await expect
        .poll(
          async () => {
            const offScreen = await toasts.evaluateAll(
              nodes =>
                nodes.filter(node => {
                  const b = node.getBoundingClientRect();
                  return b.top < 0 || b.bottom > window.innerHeight;
                }).length
            );
            const count = await toasts.count();
            return `${count > 0 ? 'toasts up' : 'no toasts'}, ${offScreen} off screen`;
          },
          { timeout: 5_000 }
        )
        .toBe('toasts up, 0 off screen');
    });

    await test.step('5. hide the results from the class and confirm', async () => {
      // MYK9-1318: Hide results is the one way back from posted. The saved check survives it,
      // so Post is one tap again in the next step. A reload closes the print panel.
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await expect(hideButton).toBeVisible({ timeout: 30_000 });
      await expect(postButton).toHaveCount(0);
      // MYK9-2709: every class is post-only, so Hide works on any posted class while online.
      await expect(hideButton).toBeEnabled({ timeout: 20_000 });
      await hideButton.click();
      const confirm = page.getByRole('alertdialog');
      await expect(confirm.getByText(/^Hide results for .+\?$/)).toBeVisible();
      await confirm.getByRole('button', { name: 'Hide results' }).click();
      await expect(postButton).toBeVisible({ timeout: 20_000 });
      await expect(hideButton).toHaveCount(0);
    });

    await test.step('6. post again with one tap, so the print and initials steps start posted', async () => {
      // Hide and Post are both replicated class writes; the later one wins. Reload until the
      // class reads not posted and Post is offered, so the step starts from a settled page.
      await expect(async () => {
        await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
        await expect(postButton).toBeEnabled({ timeout: 10_000 });
      }).toPass({ timeout: 60_000 });
      await postButton.click();
      await expect(page.getByText('Results posted').first()).toBeVisible({ timeout: 20_000 });
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await expect(hideButton).toBeVisible({ timeout: 30_000 });
    });

    await test.step('7. print the Results sheet and Result labels from their reports', async () => {
      await openPrintRecords(page);
      for (const label of ['Results sheet', 'Result labels']) {
        await expect(paperworkRow(page, label).getByText('Not confirmed printed')).toBeVisible({
          timeout: 20_000,
        });
      }
      const reportUrl = (reportId: string) =>
        `/shows/${encodeURIComponent(showId)}/reports?report=${reportId}&trialId=${encodeURIComponent(trialId)}&classId=${encodeURIComponent(classId)}`;
      await printFromReport(page, reportUrl('results-sheet'), 'results-sheet');
      await printFromReport(page, reportUrl('result-labels'), 'result-labels');
    });

    await test.step('8. back on Show Desk both read printed; on Finish, record the judge initials', async () => {
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await openPrintRecords(page);
      // A print Reports just recorded must read Printed here too, not Stale: the two pages
      // fingerprint the class from different read paths (buildReportPaperworkDescriptor).
      for (const label of ['Results sheet', 'Result labels']) {
        await expect(paperworkRow(page, label).getByText(/^Printed /)).toBeVisible({
          timeout: 30_000,
        });
      }
      await page.goto(finishUrl, { waitUntil: 'domcontentloaded' });
      await expect(signOff).toBeVisible({ timeout: 20_000 });
      const record = signOff.getByRole('button', { name: /^Record initials/ });
      await expect(record).toBeEnabled();
      await record.click();
      await expect(page.getByText('Initials recorded on 1 class')).toBeVisible({
        timeout: 20_000,
      });
    });

    await test.step('9. reload: posted, checked and initialed', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(signOff.getByText(/^All initialled$/).first()).toBeVisible({
        timeout: 20_000,
      });
      // The per-class state and its Undo sit in the row's class list, folded by default.
      await signOff.locator('summary').first().click();
      await expect(signOff.getByText('Initialed by judge').first()).toBeVisible();
      await expect(
        signOff.getByRole('button', { name: `Undo initials: ${CLASS_NAME}` })
      ).toBeVisible();
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await expect(scores.getByText(/Scores checked by you/)).toBeVisible({ timeout: 30_000 });
      await expect(bar.getByText('Posted.', { exact: true })).toBeVisible();
    });

    await test.step('10. the same class and the Finish page on a 375px phone fit the screen', async () => {
      await page.setViewportSize(PHONE);
      await gotoReadyOrChunkReload(page, deskUrl, scores);
      await expectNoHorizontalOverflow(page, 'Show Desk finished class at 375px');
      await gotoReadyOrChunkReload(page, finishUrl, page.locator('section#judge-days'));
      await expectNoHorizontalOverflow(page, 'Finish page at 375px');
    });
  });
});
