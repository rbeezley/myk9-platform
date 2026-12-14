import { expect, test, type Locator, type Page } from '@playwright/test';
import { SECRETARY_USER, signInAsSecretary } from '../shared/auth';
import { currentMonthWizardDates } from '../../shared/wizardDates';
import { WIZARD_STEP, openWizardStep } from '../../shared/wizardStep';
import {
  installSecretaryFixture,
  SECRETARY_FIXTURE_SHOW_ID,
  secretaryFixtureShowStartDate,
} from '../../helpers/secretaryFixture';
import {
  type BrowserHealth,
  createBrowserHealth,
  summarizeHealth,
  watchBrowserHealth,
  writeUatFinding,
} from '../shared/artifacts';

const strictBrowserHealth = process.env.QA_STRICT_BROWSER_HEALTH !== 'false';
// The proof command pins --workers=1 so the UAT finding artifact order stays
// stable while browser health is collected per test.
const healthByTest = new Map<string, BrowserHealth>();

test.describe('Secretary QA regression proof', () => {
  test.skip(
    !SECRETARY_USER.email || !SECRETARY_USER.password,
    'Secretary QA regression proof requires E2E_SECRETARY_EMAIL and E2E_SECRETARY_PASSWORD'
  );

  test.beforeEach(async ({ page }, testInfo) => {
    const health = createBrowserHealth();
    healthByTest.set(testInfo.testId, health);
    watchBrowserHealth(page, health);
  });

  test.afterEach(async ({ page }, testInfo) => {
    // Playwright requires fixture destructuring for hooks; this proof does not
    // need the page after health listeners have already captured failures.
    void page;
    const health = healthByTest.get(testInfo.testId) ?? createBrowserHealth();
    const details = summarizeHealth(health);
    const status = testInfo.status === testInfo.expectedStatus ? 'passed' : 'failed';
    await writeUatFinding(testInfo, 'Secretary', 'QA regression proof', status, details);
    healthByTest.delete(testInfo.testId);

    if (strictBrowserHealth) {
      expect(details, details.join('\n')).toEqual([]);
    }
  });

  test('dashboard attention items stay scoped to managed shows', async ({ page }) => {
    await signInAsSecretary(page, '/secretary/dashboard');

    await expect(
      page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })
    ).toBeVisible({
      timeout: 15000,
    });

    const managedText = await page.locator('text=/Managing \\d+ shows?/').first().textContent();
    expect(managedText).toBeTruthy();

    if (managedText?.includes('Managing 0 shows')) {
      await expect(page.getByText(/pending review/i)).not.toBeVisible();
    }
  });

  test('wizard route exposes complete style options and stable date ranges', async ({ page }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    await expect(page.getByRole('heading', { name: 'Add Show', level: 2 })).toBeVisible({
      timeout: 15000,
    });
    await expect(page).toHaveURL(/\/secretary\/create-show\/wizard/);

    const dates = currentMonthWizardDates();
    await selectRange(page, page.getByRole('button', { name: /Show Dates/i }), {
      start: dates.show.start.pick,
      end: dates.show.end.pick,
    });
    const showRange = new RegExp(`${dates.show.start.display}.*${dates.show.end.display}`, 'i');
    await expect(page.locator('#show-dates')).toContainText(showRange);

    // The entry period and More options are on the Entries step (MYK9-3047).
    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    await expect(page.getByRole('heading', { name: 'Entry dates and fees' })).toBeVisible();

    // Premium List Style is collapsed by default under "More options".
    await page.getByRole('button', { name: /More options/i }).click();
    await page.getByLabel('Premium List Style').click();
    const styleOptions = [
      'Monogram (default)',
      'Banner',
      'Headline',
      'Magazine',
      'Poster',
      'Gazette',
      'Field Guide',
      'Heritage',
    ];
    for (const label of styleOptions) {
      await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');

    await selectRange(page, page.getByRole('button', { name: /Entry Period/i }), {
      start: dates.entry.start.pick,
      end: dates.entry.end.pick,
    });
    const entryRange = new RegExp(`${dates.entry.start.display}.*${dates.entry.end.display}`, 'i');
    await expect(page.locator('#show-entry-period')).toContainText(entryRange);

    // Picking the entry period left the show dates alone.
    await openWizardStep(page, WIZARD_STEP.BASICS);
    await expect(page.locator('#show-dates')).toContainText(showRange);
  });

  test('trial configuration uses human AKC labels and required event numbers', async ({ page }) => {
    // Hermetic show (docs/plan-hermetic-e2e-fixtures.md). This case opened the
    // seeded show until staging was emptied on 2026-09-20 and the wizard fell
    // to "We couldn't open this show". The fixture aborts writes, so nothing
    // here can save into the secretary's real club.
    await installSecretaryFixture(page);
    await signInAsSecretary(
      page,
      `/secretary/create-show/wizard?showId=${SECRETARY_FIXTURE_SHOW_ID}&mode=add-trials`
    );

    await expect(page.getByRole('heading', { name: 'Add Trials', level: 2 })).toBeVisible({
      timeout: 15000,
    });
    // Only an ENABLED action: the button is disabled until the show's trials
    // load, and a forced click on a disabled one adds nothing (MYK9-755).
    const addTrialAction = page
      .getByRole('button', { name: /^Add (First|Another) Trial$/, disabled: false })
      .first();
    await expect(addTrialAction).toBeVisible({ timeout: 15000 });
    await addTrialAction.click();

    const eventNumber = page.getByPlaceholder('Required: AKC event number');
    await expect(eventNumber).toBeVisible();
    await expect(eventNumber).toHaveAttribute('required', '');

    // This is a Base UI Select (@base-ui/react/select), not Radix. Its options
    // are recomputed (TrialConfigurationStep `trialTypeOptions` useMemo) when the
    // show's `organization` hydrates from the show query and templates load — both
    // async, both landing AFTER this row mounts. A single `click({ force: true })`
    // can fire the open during one of those re-render windows; Base UI then leaves
    // the portal open-but-empty (or detached) for the full timeout, passing only on
    // the next run's fresh open. Re-open inside toPass() so each attempt re-clicks
    // the trigger and re-asserts content — deterministically recovering from a
    // re-render that dropped the popup, instead of racing a single forced open.
    const trialTypeTrigger = page.getByLabel(/Trial Type/i);
    const scentWorkOptionByRole = page.getByRole('option', { name: 'Scent Work', exact: true });
    await expect(async () => {
      if (!(await scentWorkOptionByRole.isVisible().catch(() => false))) {
        await trialTypeTrigger.click();
      }
      await expect(scentWorkOptionByRole).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    for (const label of ['Scent Work', 'Obedience', 'Rally', 'Obedience & Rally', 'Tracking']) {
      await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('option', { name: /scent_work/i })).toHaveCount(0);
    const scentWorkOption = page
      .getByRole('option', { name: 'Scent Work', exact: true })
      .filter({ visible: true });
    await expect(scentWorkOption).toHaveCount(1);
    await scentWorkOption.click();

    const trialDateTime = page.getByLabel(/^Trial Date/i);
    await expect(trialDateTime).toBeVisible();
    await trialDateTime.press('Enter');
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('grid') });
    // The picker opens on the show's start date. A UTC-midnight date can read as
    // the previous day in US timezones, so accept that day's month too. Compare
    // against the FIXTURE's date, not today: a show 30 days out starts next year
    // in December (Codex review, #2392). Month values are 0-based (`getMonth()`).
    const start = secretaryFixtureShowStartDate();
    const startDay = new Date(`${start}T12:00:00`);
    const dayBefore = new Date(startDay.getTime() - 86_400_000);
    const accepted = [startDay, dayBefore].map(d => `${d.getFullYear()}-${d.getMonth()}`);
    const pickedYear = await dialog.locator('select').nth(1).inputValue();
    const pickedMonth = await dialog.locator('select').first().inputValue();
    expect(
      accepted,
      `the picker opened on ${pickedYear}-${pickedMonth} (0-based month), not the show start ${start}`
    ).toContain(`${pickedYear}-${pickedMonth}`);
  });
});

async function selectRange(page: Page, trigger: Locator, dates: { start: RegExp; end: RegExp }) {
  await trigger.click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('grid') });
  await expect(dialog).toBeVisible();
  await clickCalendarDay(dialog, dates.start);
  await clickCalendarDay(dialog, dates.end);
  const done = dialog.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();
  // The Base UI popover can briefly reposition after range selection; DOM click
  // keeps this helper from failing on Playwright-only actionability jitter.
  await done.evaluate((button: HTMLButtonElement) => button.click());
  await expect(dialog).not.toBeVisible();
}

async function clickCalendarDay(dialog: Locator, name: RegExp) {
  const day = dialog.getByRole('button', { name }).first();
  await expect(day).toBeVisible();
  await day.click();
}
