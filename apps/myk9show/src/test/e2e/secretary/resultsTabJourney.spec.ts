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
    // The last dog has no next dog, so only Save is offered (MYK9-2854).
    const save = page.getByRole('button', {
      name: dog === 'Cooper' ? 'Save' : 'Save & Next',
      exact: true,
    });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(row).toContainText('Q', { timeout: 20_000 });
  }
  await expect(page.getByText('2 of 2 scored').first()).toBeVisible({ timeout: 20_000 });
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

/** The two sheets the journey prints, by their class checklist step labels (MYK9-2757). */
const PRINTED_STEPS = ['Preliminary results', 'Result labels'] as const;

/**
 * Open the class checklist's steps if they are folded. The checklist renders after the class
 * reads in, not at `domcontentloaded`, so this waits for the toggle before deciding.
 */
async function openSteps(page: Page) {
  const toggle = page.getByRole('button', { name: /^(Show|Hide) steps$/ });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/**
 * A print step of the class checklist, by its accessible name (`classStepAccessibleName`:
 * "Preliminary results, not done. Open print preview"), in the given state.
 */
function printStep(page: Page, label: string, state: 'done' | 'not done'): Locator {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('button', {
    name: new RegExp(`^${escaped}, ${state}\\b.*Open print preview$`),
  });
}

/** Counts the report iframes' print() calls, on the top window (see `stubFramePrint`). */
declare global {
  interface Window {
    __myk9PrintCalls?: number;
  }
}

/** How many times a report iframe has called print() on this page so far. */
function printCalls(page: Page): Promise<number> {
  return page.evaluate(() => window.__myk9PrintCalls ?? 0);
}

/**
 * Init script: stub print() on every iframe window at the moment the app reads it. The system
 * dialog is not testable, and the panel records a print only once the dialog CLOSES
 * (`printIframeAndWait` listens for `afterprint` on the frame), so the stub counts the call on
 * the top window and reports the dialog closed from the frame that printed. Nothing else signals
 * a close: a regression that never reaches the frame's print() records nothing and fails the
 * step (MYK9-2757, Codex round 1).
 *
 * Patching `HTMLIFrameElement.prototype.contentWindow` rather than stubbing the frames once
 * before the tap: the preview frame mounts and rebuilds on its own schedule, and a frame the
 * stub missed calls a print() that never closes, leaving the panel on "Printing…" for good
 * (Regression run 47447833580). The app reads `contentWindow` right before it prints, so the
 * stub is always the one it calls.
 */
function stubFramePrint() {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  const read = descriptor?.get;
  if (!read) return;
  const topWindow = window;
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get(this: HTMLIFrameElement) {
      const frameWindow = read.call(this) as Window | null;
      if (frameWindow) {
        try {
          frameWindow.print = () => {
            topWindow.__myk9PrintCalls = (topWindow.__myk9PrintCalls ?? 0) + 1;
            frameWindow.dispatchEvent(new Event('afterprint'));
          };
        } catch {
          // A cross-origin frame (not a report preview) refuses the stub; leave it.
        }
      }
      return frameWindow;
    },
  });
}

/**
 * Print one sheet from its step on the class checklist, through the class print panel, and wait
 * for the step to read done. The report frame's print() must be called (counted by
 * `stubFramePrint`), and the step reads done only from the print the panel recorded. A tap
 * while the report is still building records nothing (the panel says so), so the tap is retried.
 */
async function printFromStep(page: Page, label: string) {
  await openSteps(page);
  await printStep(page, label, 'not done').click();
  const print = page.getByRole('button', { name: 'Print', exact: true });
  await expect(print).toBeVisible({ timeout: 30_000 });
  const before = await printCalls(page);
  await expect(async () => {
    if ((await print.isVisible()) && (await print.isEnabled())) {
      await print.click({ timeout: 5_000 });
    }
    expect(await printCalls(page), `${label}: the report frame's print() was called`).toBe(
      before + 1
    );
    // A recorded print closes the panel, which hands the checklist back.
    await expect(print).toBeHidden({ timeout: 5_000 });
    await openSteps(page);
    await expect(printStep(page, label, 'done')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

test.describe('Show Desk and Finish: scored -> posted -> hidden -> posted -> printed -> initialled', () => {
  // MYK9-1114: attaches console/network/toast text on failure (traces are not uploaded).
  installBrowserDiagnostics(test);

  test.skip(
    !DATA_REQUIRED,
    'Stateful: writes scores, the paper check, a release, print records and judge initials. ' +
      'Runs only on the seeded isolated Playwright Regression target.'
  );

  test('a secretary takes the fixture class from scores to a signed-off day (MYK9-1031)', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // A second net behind the DATA_REQUIRED skip: nothing here may reach shared staging.
    await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
    // The system print dialog is not testable: stub it in every frame so a headed run never
    // stops on it, and stub every report frame's print() as the app reads it (`stubFramePrint`),
    // which `printFromStep` counts.
    await page.addInitScript(() => {
      window.print = () => undefined;
    });
    await page.addInitScript(stubFramePrint);

    const capture = captureRestAuth(page);
    let showId = '';
    let classId = '';
    // MYK9-2693: a finished class is checked, posted and printed on Show Desk, opened on its day
    // with the class in focus; the Finish page keeps the judge's initials and Submit and Close.
    let deskUrl = '';
    let finishUrl = '';
    const scores = page.getByRole('region', { name: /scores$/ });
    const bar = page.getByTestId('focused-class-results-bar');
    const postButton = bar.getByRole('button', { name: 'Post and print results' });
    const hideButton = bar.getByRole('button', { name: 'Hide results' });
    const today = todayInFixtureZone();
    // The judge-day row on Finish. The fixture has one class a day, so today's row is the class's
    // whole judge-day.
    const signOff = page.locator(`section#judge-days li[data-judge-day="${today}"]`);

    await test.step('1. sign in and find the fixture class', async () => {
      await signInAsSecretary(page);
      ({ showId, classId } = await findFixtureClass(page, await capture.get(), today));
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
      // MYK9-1217: the stack of toasts stays fully on screen (never over the header) and never
      // over the open panel's Print button, measured on the rendered page.
      const toasts = page.locator('[data-sonner-toast]');
      await expect(toasts.first()).toBeVisible();
      const panelPrint = await page
        .getByRole('button', { name: 'Print', exact: true })
        .boundingBox();
      expect(panelPrint, 'the print panel shows its Print button').not.toBeNull();
      await expect
        .poll(
          async () => {
            // Measured in the page: the viewport height is the browser's, not the test runner's.
            const boxes = await toasts.evaluateAll(nodes =>
              nodes.map(node => {
                const b = node.getBoundingClientRect();
                return {
                  top: b.top,
                  bottom: b.bottom,
                  left: b.left,
                  right: b.right,
                  viewport: window.innerHeight,
                };
              })
            );
            const offScreen = boxes.filter(b => b.top < 0 || b.bottom > b.viewport).length;
            const overPrint = boxes.filter(
              b =>
                b.left < panelPrint!.x + panelPrint!.width &&
                b.right > panelPrint!.x &&
                b.top < panelPrint!.y + panelPrint!.height &&
                b.bottom > panelPrint!.y
            ).length;
            return `${boxes.length > 0 ? 'toasts up' : 'no toasts'}, ${offScreen} off screen, ${overPrint} over Print`;
          },
          { timeout: 5_000 }
        )
        .toBe('toasts up, 0 off screen, 0 over Print');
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
      await expect(confirm.getByText(`Hide results for ${CLASS_NAME}?`)).toBeVisible();
      await confirm.getByRole('button', { name: 'Hide results' }).click();
      await expect(postButton).toBeVisible({ timeout: 20_000 });
      await expect(hideButton).toHaveCount(0);
    });

    await test.step('6. post again with one tap; after a reload the class reads checked and posted', async () => {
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
      await expect(scores.getByText(/Scores checked by you/)).toBeVisible({ timeout: 30_000 });
      await expect(bar.getByText('Posted.', { exact: true })).toBeVisible();
    });

    await test.step('7. print the preliminary results and result labels from the class checklist', async () => {
      // MYK9-2757: class printing moved to Show Desk (MYK9-2693). Neither sheet has been printed
      // yet; each prints from its own step and reads done once the panel records it.
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await openSteps(page);
      for (const label of PRINTED_STEPS) {
        await expect(printStep(page, label, 'not done')).toBeVisible({ timeout: 30_000 });
      }
      for (const label of PRINTED_STEPS) {
        // Toasts from the last step clear first, so none sits over the panel's Print button.
        await page.mouse.move(0, 0);
        await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
        await printFromStep(page, label);
      }
    });

    await test.step('8. after a reload both steps still read done', async () => {
      await page.goto(deskUrl, { waitUntil: 'domcontentloaded' });
      await openSteps(page);
      for (const label of PRINTED_STEPS) {
        await expect(printStep(page, label, 'done')).toBeVisible({ timeout: 30_000 });
      }
    });

    await test.step('9. on Finish, record the judge initials for the day', async () => {
      await page.goto(finishUrl, { waitUntil: 'domcontentloaded' });
      await expect(signOff).toBeVisible({ timeout: 30_000 });
      const record = signOff.getByRole('button', { name: /^Record initials/ });
      await expect(record).toBeEnabled({ timeout: 20_000 });
      await record.click();
      await expect(page.getByText('Initials recorded on 1 class').first()).toBeVisible({
        timeout: 20_000,
      });
    });

    await test.step('10. reload: the day reads complete, with Undo on the class', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      // A finished day is folded until it is asked for.
      const day = page.locator(`section#judge-days details[data-judge-day-group="${today}"]`);
      await expect(day.locator('summary')).toContainText('Complete', { timeout: 30_000 });
      await day.locator('summary').click();
      // The per-class state and its Undo sit behind the row's status.
      await signOff.getByRole('button', { name: /^Initials recorded: .* classes$/ }).click();
      await expect(signOff.getByText('Initialed by judge').first()).toBeVisible();
      await expect(
        signOff.getByRole('button', { name: `Undo initials: ${CLASS_NAME}` })
      ).toBeVisible();
    });

    await test.step('11. the same class and the Finish page on a 375px phone fit the screen', async () => {
      await page.setViewportSize(PHONE);
      await gotoReadyOrChunkReload(page, deskUrl, scores);
      await expectNoHorizontalOverflow(page, 'Show Desk finished class at 375px');
      await gotoReadyOrChunkReload(page, finishUrl, page.locator('section#judge-days'));
      await expectNoHorizontalOverflow(page, 'Finish page at 375px');
    });
  });
});
