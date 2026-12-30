import { test, expect, Page } from '@playwright/test';
import { signInAsSecretary } from '../helpers/testUsers';
import { expandReportPhases } from '../helpers/reportPhases';

/**
 * UI-driven e2e for the Reports page — secretary role.
 *
 * Strategy:
 *   - Sign in as the secretary fixture, land on /secretary/reports.
 *   - Verify the main groups render (Before / During / Results / After the show /
 *     Financials; MYK9-3251 replaced the four show-phase sections), and that
 *     the rest stay reachable under "More reports & AKC forms". None is gated
 *     by show status.
 *   - Pick "Financial Report" and verify it renders the report header (with
 *     either fee-bearing rows or the empty-state — either path proves
 *     reachability).
 *   - Regression guard for the /qa-feature shows-as-secretary walk
 *     (2026-04-26): financial + statistics reports were silently hidden
 *     by the dropdown's category filter.
 *
 * Auth: TEST_USERS.SECRETARY (`secretary@myk9t.com`, password in env).
 */

test.describe.configure({ mode: 'serial' });

// Reports now live under the show-scoped workbench route; the standalone
// /secretary/reports redirects to the dashboard (no show context).
const SHOW_ID = '4584f257-19b5-4016-aae6-5e7827b769cb';
const REPORTS_PATH = `/shows/${SHOW_ID}/reports`;

// The catalog is shown as phase sections of report cards (MYK9-1033), not a dropdown.
// A card's select button carries the report name.
function getReportCard(page: Page, name: string) {
  return page.getByTestId('report-card').filter({ hasText: name }).first();
}

test.describe('Reports UI — secretary', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  test('report picker renders every everyday group', async ({ page }) => {
    await page.goto(REPORTS_PATH);

    // INTENT (regression guard, carried across the MYK9-630 phase-3 regroup and the MYK9-3251
    // picker): every everyday group label must be present. The guard exists
    // because a grouping map that omits a bucket silently hides every report in
    // it — that is how Financial Report and the four entry-counts reports
    // disappeared for weeks under the old category headings.
    for (const label of ['Before', 'During', 'Results', 'After the show', 'Financials']) {
      await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible();
    }

    // Financial Report and the four statistics reports are reachable.
    await expandReportPhases(page);
    for (const name of [
      'Financial Report',
      'Show Entry Counts',
      'Trial Entry Counts',
      'Breed Entry Counts',
      'Judge Entry Counts',
    ]) {
      await expect(getReportCard(page, name)).toBeVisible();
    }
  });

  test('selecting Financial Report changes the report type and renders some result', async ({
    page,
  }) => {
    await page.goto(REPORTS_PATH);
    await expandReportPhases(page);
    const card = getReportCard(page, 'Financial Report');
    await card.getByRole('button').first().click();

    // The selected report's own heading names it. Below 1024px the list hides once a report is
    // open (MYK9-3251), so the card itself is not the thing to check.
    await expect(
      page
        .getByRole('region', { name: 'Selected report' })
        .getByRole('heading', { level: 2, name: 'Financial Report' })
    ).toBeVisible();

    // Codex 4869 r2 (MYK9-2710): the Financial Report renders without entries, so every result
    // is inside the preview frame: the net total (the show holds money), the money notice (the
    // read failed or was refused), or the report's own empty state.
    const frame = page.frameLocator('iframe[title="Report Preview"]');
    await expect(frame.getByRole('heading', { level: 1 })).toContainText('Financial Report', {
      timeout: 10000,
    });
    const netRetained = frame.getByText(/Net Retained: \$\d[\d,]*\.\d{2}/);
    const moneyNotice = frame.getByText(/Money totals (need a connection|can't be printed)/);
    const financialEmpty = frame.getByText(/No entries match/i);
    await expect(netRetained.or(moneyNotice).or(financialEmpty).first()).toBeVisible();
  });
});
