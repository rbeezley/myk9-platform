/**
 * MYK9-2766: My Dogs → Career → Past Results for a dog with a scored class that is not posted yet.
 *
 * Since MYK9-2709 the result view returns a scored, unposted row with every result field null.
 * The card passed that null status to `ResultBadge`, which threw on `toUpperCase`, and the whole
 * dog page fell to the error boundary. Unit tests missed it because their fixture kept the
 * pre-2709 shape. This spec serves the view's real shape for an unposted row beside a posted one
 * and opens the tab in a real browser.
 *
 * Hermetic: every row comes from the exhibitor fixture; sign-in is the only live call.
 */
import { test, expect } from '@playwright/test';
import { signInAsExhibitor } from '../helpers/testUsers';
import {
  installExhibitorFixture,
  entryRow,
  FIXTURE_DOG_ID,
  FIXTURE_SHOW_NAME,
  FIXTURE_TRIAL_ID,
  FIXTURE_CLASS_ID,
} from '../helpers/exhibitorFixture';
import { fulfillRows, isCountProbe } from '../helpers/postgrestRoute';

const POSTED_SHOW_NAME = 'Fixture Posted Trial';
const POSTED_CLASS_ID = 'f1f1f1f1-0000-0000-0000-000000000022';

/** Scored, class not posted yet: the view withholds every result field (MYK9-2709). */
const UNPOSTED = entryRow({
  id: 'f1f1f1f1-0000-0000-0000-000000000061',
  is_scored: true,
  result_status: null,
  result_text: null,
  search_time_seconds: null,
  total_faults: null,
  final_placement: null,
  class_results_released_at: null,
  scoring_completed_at: '2099-01-10T15:00:00.000Z',
  show_name: FIXTURE_SHOW_NAME,
  show_start_date: '2099-01-10',
  class_name: 'Interior Novice A',
  class_level: 'Novice',
  class_element: 'Interior',
});

/** Scored and posted, judge not initialled yet: Q, placement and "preliminary". */
const POSTED = entryRow({
  id: 'f1f1f1f1-0000-0000-0000-000000000062',
  class_id: POSTED_CLASS_ID,
  is_scored: true,
  result_status: 'qualified',
  result_text: 'Q',
  search_time_seconds: 42.5,
  total_faults: 0,
  final_placement: 1,
  class_results_released_at: '2099-01-09T18:00:00.000Z',
  scoring_completed_at: '2099-01-09T15:00:00.000Z',
  show_name: POSTED_SHOW_NAME,
  show_start_date: '2099-01-09',
  class_name: 'Container Novice A',
  class_level: 'Novice',
  class_element: 'Container',
});

test.describe('Career → Past Results with a scored class not posted yet (MYK9-2766)', () => {
  test('shows the waiting line, leaks no result, and does not crash', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await installExhibitorFixture(page, { entries: [UNPOSTED, POSTED] });
    // The history's two follow-up reads: trial dates and the judge's initials.
    await page.route('**/rest/v1/trials*', async route => {
      if (isCountProbe(route)) return fulfillRows(route, []);
      await fulfillRows(route, [{ id: FIXTURE_TRIAL_ID, date: '2099-01-10' }]);
    });
    await page.route('**/rest/v1/classes*', async route => {
      if (isCountProbe(route)) return fulfillRows(route, []);
      await fulfillRows(route, [
        { id: FIXTURE_CLASS_ID, judge_signed_off_at: null },
        { id: POSTED_CLASS_ID, judge_signed_off_at: null },
      ]);
    });

    await signInAsExhibitor(page, `/dogs/${FIXTURE_DOG_ID}?section=career`);

    const careerNav = page
      .getByRole('tablist', { name: 'Career view' })
      .or(page.getByLabel('Career view'))
      .first();
    await expect(careerNav).toBeVisible({ timeout: 20000 });
    const pastResultsTab = careerNav.getByRole('tab', { name: /Past Results/ });
    if (await pastResultsTab.count()) {
      await pastResultsTab.click();
    } else {
      await careerNav.selectOption({ label: 'Past Results' });
    }

    const unpostedCard = page
      .locator('.myk9-record-card')
      .filter({ has: page.getByRole('link', { name: FIXTURE_SHOW_NAME }) });
    const postedCard = page
      .locator('.myk9-record-card')
      .filter({ has: page.getByRole('link', { name: POSTED_SHOW_NAME }) });

    await expect(unpostedCard).toBeVisible({ timeout: 15000 });
    await expect(unpostedCard).toContainText('Results not posted yet');
    // Nothing of the unposted result: no Q/NQ, placement, time or "preliminary".
    await expect(unpostedCard).not.toContainText(/\bN?Q\b|#\d|preliminary|0:42/);

    // Positive control: the posted card beside it renders its result, so the page really loaded.
    await expect(postedCard).toContainText('Q');
    await expect(postedCard).toContainText('#1');
    await expect(postedCard).toContainText('preliminary');

    await expect(page.getByText("We couldn't open this page")).toHaveCount(0);
    expect(pageErrors.filter(m => /toUpperCase/.test(m))).toEqual([]);
  });
});
