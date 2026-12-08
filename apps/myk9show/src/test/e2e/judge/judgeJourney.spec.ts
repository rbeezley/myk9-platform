import { expect, test } from '@playwright/test';
import { signInAsJudge } from '../uat/shared/auth';

/**
 * Suite category: feature-audit.
 *
 * Judge dashboard journey (MYK9-42). Covers the judge-as-primary-actor surfaces
 * that exist today: the assignments dashboard (Today/Upcoming/Past), the
 * personal stats page, and the shared results dashboard. Read-only — no entry
 * data is mutated.
 *
 * MYK9-850: the mock-data check-in dashboard and gate steward screen were
 * deleted (no nav path ever reached them); `/judge/check-in` now redirects
 * to `/`, the role-aware home, because the retired route also admitted
 * stewards and `/judge/dashboard` is judge/admin only.
 *
 * NOT covered here — "assignment acceptance": judge_assignments supports an
 * 'invited' status (see assignmentStatus.ts ACTIVE_JUDGE_ASSIGNMENT_STATUSES), but
 * no UI anywhere accepts/declines an invited assignment; every seeded
 * assignment for e2e-judge is pre-'confirmed'. This is a feature gap, not a
 * seed gap — see SUMMARY (MYK9-42) for detail. "Judge book" and "results
 * sign-off" are represented by the at-show scoresheet's Confirm & Submit step,
 * already covered by show/atShowJudgeScoring.spec.ts (currently test.fixme on
 * a real RLS read gap — see that file).
 */

test.describe('Judge dashboard journey', () => {
  test('shows judging assignments grouped by Today/Upcoming/Past sections', async ({ page }) => {
    await signInAsJudge(page, '/judge/dashboard');
    await expect(page).toHaveURL(/\/judge\/dashboard/);

    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible({
      timeout: 15_000,
    });

    // Stacked sections (MYK9-2878): the dashboard buckets assignments client-side by date.
    // Today starts open; Upcoming and Past start collapsed and open on a tap.
    const todaySection = page.getByRole('button', { name: /^Today/i });
    const upcomingSection = page.getByRole('button', { name: /^Upcoming/i });
    const pastSection = page.getByRole('button', { name: /^Past/i });
    await expect(todaySection).toHaveAttribute('aria-expanded', 'true');
    await expect(upcomingSection).toHaveAttribute('aria-expanded', 'false');
    await expect(pastSection).toHaveAttribute('aria-expanded', 'false');

    await upcomingSection.click();
    await expect(upcomingSection).toHaveAttribute('aria-expanded', 'true');

    await pastSection.click();
    await expect(pastSection).toHaveAttribute('aria-expanded', 'true');
  });

  test('navigates to My Stats and shows assignment status', async ({ page }) => {
    await signInAsJudge(page, '/judge/stats');
    await expect(page).toHaveURL(/\/judge\/stats/);

    await expect(page.getByRole('heading', { name: 'My Stats', level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Assignment Status')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Upcoming Assignments' })).toBeVisible();
  });

  test('redirects the retired mock-data check-in bookmark to the judge dashboard', async ({
    page,
  }) => {
    await signInAsJudge(page, '/judge/check-in');
    await expect(page).not.toHaveURL(/\/judge\/check-in/);
    await expect(page).toHaveURL(/\/judge\/dashboard/);
  });

  test('redirects the retired shared results dashboard bookmark', async ({ page }) => {
    await signInAsJudge(page, '/results/dashboard');
    await expect(page).toHaveURL(/\/shows$/);

    await expect(page.getByRole('heading', { name: /shows/i }).first()).toBeVisible({
      timeout: 15_000,
    });
  });
});
