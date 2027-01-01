import { expect, test, type Page } from '@playwright/test';
import { startBlankShow } from '../../shared/wizardStep';
import { signInAsSecretary } from '../shared/auth';
import {
  installSecretaryFixture,
  NON_OWNED_DOG_CALL_NAME,
  NON_OWNED_DOG_SEARCH,
  SECRETARY_FIXTURE_SHOW_ID,
} from '../../helpers/secretaryFixture';
import {
  type BrowserHealth,
  createBrowserHealth,
  summarizeHealth,
  watchBrowserHealth,
  writeUatFinding,
} from '../shared/artifacts';
import {
  expectLauncherOption,
  launcherOption,
  launcherPageOption,
  openActionsMenu,
} from '../../helpers/actionsMenu';
import { expandReportPhases } from '../../helpers/reportPhases';

test.describe.configure({ mode: 'serial' });

// Every show-scoped case runs on the hermetic secretary show
// (docs/plan-hermetic-e2e-fixtures.md). They opened the seeded show until
// staging was emptied on 2026-09-20; the mail-in case then read "Show not
// found." and the entries case rendered its chrome around a show that no
// longer existed, which passed or failed by timing.
const SHOW_ID = SECRETARY_FIXTURE_SHOW_ID;
const healthByTest = new Map<string, BrowserHealth>();

test.describe('Phase 1 UAT - Secretary critical path', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    const health = createBrowserHealth();
    healthByTest.set(testInfo.testId, health);
    watchBrowserHealth(page, health);
  });

  test.afterEach(async ({ page }, testInfo) => {
    void page;
    const health = healthByTest.get(testInfo.testId) ?? createBrowserHealth();
    const details = summarizeHealth(health);
    const status = testInfo.status === testInfo.expectedStatus ? 'passed' : 'failed';
    await writeUatFinding(testInfo, 'Secretary', 'critical path', status, details);
    healthByTest.delete(testInfo.testId);
  });

  test('dashboard shows secretary command center and show creation affordance', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/secretary/dashboard');

    await expect(
      page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })
    ).toBeVisible({
      timeout: 15000,
    });
    // MYK9-1490: Home has no Add Show tile; the rail item reads Home.
    await expect(page.getByRole('link', { name: 'Add Show' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Home', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    // Messages is no longer a dashboard/sidebar link; PR #592 consolidated it
    // into the top Message Center panel.
    await expect(page.getByRole('button', { name: /^Message Center/ })).toBeVisible();
  });

  test('show creation wizard starts with clear required fields and validation feedback', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    await expect(page.getByRole('heading', { name: 'Add Show', level: 2 })).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByRole('button', { name: 'Select an existing show to clone' })
    ).toBeVisible();
    await startBlankShow(page);
    // The shared required marker reads "(required)" to assistive tech (MYK9-931), so assert
    // the field is labelled AND required, not a literal "Show Name *" text node.
    await expect(page.getByLabel(/^Show Name[\s*]*\(required\)/)).toBeVisible();
    await expect(page.getByLabel(/^Show Dates[\s*]*\(required\)/)).toBeVisible();
    // MYK9-3047: the entry period is on the Entries step, not Basics.
    await expect(page.getByText('Entry Period', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel(/^Location[\s*]*\(required\)/)).toBeVisible();
    await expect(page.getByText(/\d+ items? remaining/i)).toBeVisible();

    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(
      page.getByRole('status').filter({ hasText: /\d+ items? needs? attention/i })
    ).toContainText(/\d+ items? needs? attention/i);
  });

  test('mail-in registration can find a non-owned dog and reach class selection', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-05-15T12:00:00.000Z'));

    await installSecretaryFixture(page);
    await signInAsSecretary(page, `/secretary/register/${SHOW_ID}`);

    await expect(
      page.getByRole('heading', { name: 'Add entry', level: 1, exact: true })
    ).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByText('Find the dog or its owner, or add them, then choose classes and payment.')
    ).toBeVisible();
    await expect(page.getByText(/Step 1 of 4/).first()).toBeVisible();

    const search = page.getByPlaceholder(/Search all dogs/i);
    await expect(search).toBeVisible();
    await search.fill(NON_OWNED_DOG_SEARCH);
    await waitForDogSearch(page, 'echo');

    await expect(page.getByText(/^\d+ dogs?/)).toBeVisible();
    await expect(page.getByText(/No dogs match your search/i)).not.toBeVisible();

    const dog = page.getByRole('checkbox', {
      name: `Select ${NON_OWNED_DOG_CALL_NAME}`,
      exact: true,
    });
    await expect(dog).toBeVisible();
    await expect(dog).toHaveAttribute('aria-checked', 'false');
    await dog.click();
    await expect(dog).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText(/1 selected/)).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^Next/ })).toBeEnabled();

    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
      timeout: 10000,
    });
  });

  test('entry management exposes review, waitlist, and export controls', async ({ page }) => {
    test.setTimeout(60_000);
    await installSecretaryFixture(page);
    await signInAsSecretary(page, `/shows/${SHOW_ID}/entries`);

    await expect(page.getByRole('heading', { name: 'Entry Forms' })).toBeVisible({
      timeout: 15000,
    });
    // MYK9-1594: the toolbar is Search and Filter. Add entry, Export CSV
    // and the entry lists (Check-in desk among them) are rows of the header Actions menu.
    await expect(page.getByRole('button', { name: 'Add Entry', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^View:/ })).toHaveCount(0);
    await expect(
      page.getByRole('textbox', {
        name: 'Search entry forms',
      })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Filter/ })).toBeVisible();

    await openActionsMenu(page);
    // The show's own "Add entry": not the exhibitor's "Add entry for my dog", not Create new's.
    await expect(launcherPageOption(page, /^Add entry(?! for my dog)/)).toBeVisible();
    await expectLauncherOption(page, /^Export CSV/);
    await expect(launcherOption(page, /^Add late entry/)).toHaveCount(0);
    await expectLauncherOption(page, /^Check-in desk/);
    // A link to the page you are on is not an action.
    await expect(launcherOption(page, /^Open Entry Forms/)).toHaveCount(0);
    await expectLauncherOption(page, /^Waitlist/);
    await launcherOption(page, /^Waitlist/).click();

    // The Waitlist is one of Entry Forms' views, on the same switch as the forms (MYK9-3712).
    const views = page.getByRole('navigation', { name: 'Entry Forms views' });
    await expect(views.getByRole('link', { name: /^Waitlist/ })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.getByRole('link', { name: 'Waitlist settings' })).toBeVisible();
    await views.getByRole('link', { name: 'Entry forms' }).click();
    await expect(
      page.getByRole('textbox', {
        name: 'Search entry forms',
      })
    ).toBeVisible();

    // Status, Trial and Class are one Filter menu.
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByRole('option', { name: /^Needs review/ })).toBeVisible();
    await expect(page.getByRole('option', { name: /^Payment due/ })).toBeVisible();
  });

  test('reports page exposes financial and statistics report choices', async ({ page }) => {
    await installSecretaryFixture(page);
    await signInAsSecretary(page, `/shows/${SHOW_ID}/reports`);

    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible({ timeout: 15000 });

    for (const label of ['Before', 'During', 'Results', 'After the show', 'Financials']) {
      await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible();
    }

    await expandReportPhases(page);
    for (const name of ['Financial Report', 'Show Entry Counts', 'Trial Entry Counts']) {
      await expect(page.getByTestId('report-card').filter({ hasText: name }).first()).toBeVisible();
    }
  });
});

async function waitForDogSearch(page: Page, query: string) {
  await page.waitForResponse(
    response =>
      response.url().includes('/rest/v1/dogs') &&
      response.request().method() === 'GET' &&
      response.url().toLowerCase().includes(query),
    { timeout: 10000 }
  );
}
