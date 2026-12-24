import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import { entriesAcrossThreeShows, installExhibitorFixture } from './helpers/exhibitorFixture';
import { exhibitorNav } from './helpers/exhibitorNav';
import { openUpcomingShowRows } from './helpers/myShowsRows';

/**
 * E2E Tests for My Shows Page UI/UX Improvements
 *
 * Tests the following features:
 * - No fake trend data in stat cards
 * - "Find a show" primary CTA button
 * - Mobile-friendly scrollable tabs
 * - Direct status labels instead of progress bars or lifecycle steppers
 * - Context-aware "last updated" messaging
 * - Receipt button only for paid entries
 */

// Sign in against a hermetic dataset. The fixture must be installed first:
// the onboarding redirect fires on the first authenticated render, and these
// specs assert on layout and filters, not on what staging happens to hold
// (docs/plan-hermetic-e2e-fixtures.md).
async function login(page: Page) {
  // Three shows: the When / Status rail these specs read appears from the
  // exhibitor's third show (MYK9-1286).
  await installExhibitorFixture(page, { entries: entriesAcrossThreeShows() });
  await signInAsExhibitor(page, '/exhibitor/entries');
}

// Helper to navigate to My Shows
// `query`: the When (time) row shows only for an old `?tab=` link (MYK9-3294), so the
// specs that read it arrive the way such a link would.
async function navigateToMyShows(page: Page, query = '') {
  // Not `networkidle`: it needs 500ms with NO request in flight, which a page
  // with live sync may never give, and it timed out the Playwright Regression
  // run on 2026-09-24. Wait for what the tests read instead.
  await page.goto(`/exhibitor/entries${query}`, { waitUntil: 'domcontentloaded' });
  // Wait for the page shell — the exhibitor entries page renders an <h1> titled
  // "My Shows" (the route's display name; the file predates that rename).
  await expect(page.getByRole('heading', { name: 'My Shows', level: 1 })).toBeVisible({
    timeout: 15000,
  });
  // ...and for the fixture's entries to render, so an absence assertion below
  // (`toHaveCount(0)`) is made against a loaded page, never an empty shell. The
  // rail is the signal only because `login()` seeds three shows: it renders from
  // the exhibitor's third show (MYK9-1286), so the default two-show fixture
  // would time out here.
  await expect(page.getByTestId('entry-filter-strip')).toBeVisible({ timeout: 15000 });
}

test.describe('My Shows Page - Fake Trend Data Removal', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
  });

  test('should not display hardcoded trend percentages', async ({ page }) => {
    // `navigateToMyShows` already waited for the loaded page (the filter rail),
    // so these absence checks run against real content.
    // Check that no fake trend percentages exist anywhere on the page
    const fakeTrends = ['+5%', '+12%', '-3%', '+8%'];
    for (const trend of fakeTrends) {
      const trendElement = page.locator(`text="${trend}"`);
      await expect(trendElement).toHaveCount(0);
    }
  });

  test('shows no stat cards and no all-shows fee row', async ({ page }) => {
    // The four-card grid went first (Current entries / Upcoming / Completed),
    // and the last strip, the all-shows "Entry fees" total, went with MYK9-2030
    // (owner decision 2026-11-14): it added several shows together and disagreed
    // with each card's own "Pay $X". Money owed now lives on each show card.
    for (const retired of [
      /^Entry fees:/,
      /^Current entries:/,
      /^Upcoming Shows?:/,
      /^Completed Shows?:/,
    ]) {
      await expect(page.getByRole('button', { name: retired })).toHaveCount(0);
    }
  });

  test('has no collapsed summary to open on a phone', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'mobile projects only');

    // The old mobile summary line collapsed the stat grid; with the grid and the
    // fee row gone there is nothing to hide, and there must be no toggle.
    await expect(page.locator('[aria-controls="exhibitor-stat-cards"]')).toHaveCount(0);
  });
});

test.describe('My Shows Page - Find a show button', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
  });

  test('should display "Find a show" button in header', async ({ page }) => {
    const enterShowButton = page.getByRole('button', { name: 'Find a show' });
    await expect(enterShowButton).toBeVisible();
  });

  test('should navigate to Browse Shows when clicking "Find a show"', async ({ page }) => {
    const enterShowButton = page.getByRole('button', { name: 'Find a show' });
    await enterShowButton.click();

    // Should navigate to browse shows page
    await expect(page).toHaveURL(/\/shows$/);
  });

  test('has no My Shows / My Dogs tabs; they are separate rail items (MYK9-1287)', async ({
    page,
  }) => {
    await expect(page.getByRole('tablist', { name: 'Browse' })).toHaveCount(0);
    // The rail from `lg`, the header drawer on phones (the helper opens it).
    const nav = await exhibitorNav(page);
    await expect(nav.getByRole('link', { name: 'My Shows', exact: true })).toHaveAttribute(
      'href',
      '/exhibitor/entries'
    );
    await expect(nav.getByRole('link', { name: 'My Dogs', exact: true })).toHaveAttribute(
      'href',
      '/dogs'
    );
  });
});

test.describe('My Shows Page - Filter Structure', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page, '?tab=upcoming');
  });

  const timeAxis = (page: Page) => page.getByRole('radiogroup', { name: /filter by time/i });
  const statusAxis = (page: Page) =>
    page.getByRole('radiogroup', { name: /filter by entry status/i });

  test('shows no When row on the plain page: its sections do that job', async ({ page }) => {
    await navigateToMyShows(page);
    await expect(statusAxis(page)).toBeVisible();
    await expect(timeAxis(page)).toHaveCount(0);
  });

  test('renders both filter axes with scoped counts', async ({ page }) => {
    // Time and status are BOTH filters now: they narrow the same list of the
    // same cards, so neither claims tab semantics. The one-axis-per-group
    // structure Phase A created is unchanged — as six flat tabs the two axes
    // overwrote each other and the counts summed to double the entry total.
    // See docs/plan-ia-exhibitor-surface.md, Phase A.
    await expect(timeAxis(page)).toBeVisible();
    await expect(statusAxis(page)).toBeVisible();
    // No tablist at all: the filter axes are radiogroups.
    await expect(page.locator('[role="tablist"]')).toHaveCount(0);

    for (const label of ['All', 'Upcoming', 'Completed']) {
      await expect(
        timeAxis(page).getByRole('radio', { name: new RegExp(`^${label}\\s*\\d+$`) })
      ).toBeVisible();
    }
    for (const retired of ['Pending', 'Waitlist']) {
      await expect(
        timeAxis(page).getByRole('radio', { name: new RegExp(`^${retired}`) })
      ).toHaveCount(0);
    }
  });

  test('wraps the filters instead of scrolling them sideways', async ({ page }) => {
    // The tab strip used to scroll horizontally, hiding options with no
    // indication they existed.
    for (const axis of [timeAxis(page), statusAxis(page)]) {
      await expect(axis).toHaveClass(/flex-wrap/);
      await expect(axis).not.toHaveClass(/overflow-x-auto/);
    }
  });

  test('the time filter switches content when clicked', async ({ page }) => {
    const completed = timeAxis(page).getByRole('radio', { name: /^Completed\s*\d+$/ });
    await completed.click();
    await expect(completed).toHaveAttribute('aria-checked', 'true');

    const upcoming = timeAxis(page).getByRole('radio', { name: /^Upcoming\s*\d+$/ });
    await upcoming.click();
    await expect(upcoming).toHaveAttribute('aria-checked', 'true');
  });

  // The combination the old six-tab strip could not express: picking a status
  // then a time replaced the filter instead of refining it.
  test('status filter composes with the time filter instead of replacing it', async ({ page }) => {
    // Start on Completed, so picking Upcoming below is a real change of time filter.
    await navigateToMyShows(page, '?tab=completed');
    await statusAxis(page)
      .getByRole('radio', { name: /^Accepted/ })
      .click();
    await timeAxis(page)
      .getByRole('radio', { name: /^Upcoming\s*\d+$/ })
      .click();

    // Both constraints still applied.
    await expect(timeAxis(page).getByRole('radio', { name: /^Upcoming\s*\d+$/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await expect(statusAxis(page).getByRole('radio', { name: /^Accepted/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    // The URL contract is unchanged by the tabs-to-chips move.
    await expect(page).toHaveURL(/status=accepted/);
    await expect(page).toHaveURL(/tab=upcoming/);
  });

  // Upcoming + Completed must account for every entry exactly once. Two axes
  // rendered as siblings is what made the counts sum to 136 for 68 entries.
  test('Upcoming and Completed partition All', async ({ page }) => {
    const countOf = async (label: string) => {
      const name = await page
        .getByRole('radiogroup', { name: /filter by time/i })
        .getByRole('radio', { name: new RegExp(`^${label}\\s*\\d+$`) })
        .textContent();
      return Number((name ?? '').replace(/\D+/g, ''));
    };

    const [all, upcoming, completed] = await Promise.all([
      countOf('All'),
      countOf('Upcoming'),
      countOf('Completed'),
    ]);

    expect(upcoming + completed).toBe(all);
  });
});

test.describe('My Shows Page - Mobile Filter Usability', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE size

  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page, '?tab=upcoming');
  });

  test('every filter is reachable on a phone without sideways scrolling', async ({ page }) => {
    // These used to be tabs in a horizontally scrolling strip, so an option
    // past the fold had no affordance saying it existed. Chips wrap.
    //
    // REACHABLE, not visible: the distinction is the whole point of this test.
    //
    // It asserted `toBeInViewport()` until #1950 ("keep past-due entry balances
    // visible") made the fixture account owe money (MYK9-337). Every dollar the
    // account owes is past-due and its current unpaid total is zero, so before
    // that change `amountDue` was 0, `paidInFull` was true, and the ENTRY FEES
    // card rendered its short variant. #1950 turned it into the tall one -- a
    // big figure, a "due of" line and a Finish Payment button, roughly a
    // hundred pixels -- which pushed the wrapped third chip below the 375x667
    // fold and reddened this spec on a page that was behaving correctly.
    //
    // Two reasons above-the-fold was never the property to pin:
    //
    //   1. It is coupled to the height of EVERY element above the strip, so any
    //      correct change up-page can break it. That is what happened.
    //   2. It is coupled to how many DIGITS the live counts have. "Completed
    //      191" is wider than "Completed 19", so the wrap point moves as
    //      staging accumulates entries. The row needs ~401px of the 375px
    //      available, and the margin was thin even at two digits -- this was
    //      one data increment from failing regardless of #1950.
    //
    // The risk the test actually exists for is SIDEWAYS clipping: a chip you
    // cannot see and are given no hint about. A chip on a second wrapped line,
    // reached by ordinary vertical scrolling, has full affordance.
    //
    // So assert that -- every chip lies inside the viewport's horizontal
    // bounds, and the group itself does not scroll sideways.
    //
    // Do NOT call `scrollIntoViewIfNeeded()` before these checks. It scrolls a
    // horizontally scrolling container's chip INTO view, after which the
    // clipping assertions pass and the regression this test exists to catch
    // goes undetected. That was measured, not assumed: an earlier draft of this
    // fix did exactly that and passed against a `flex-nowrap overflow-x-auto`
    // strip. As written, that mutation fails here.
    const timeAxis = page.getByRole('radiogroup', { name: /filter by time/i });
    await expect(timeAxis).toBeVisible();

    const viewportWidth = page.viewportSize()?.width ?? 0;
    expect(viewportWidth).toBeGreaterThan(0);

    for (const label of ['All', 'Upcoming', 'Completed']) {
      const chip = timeAxis.getByRole('radio', { name: new RegExp(`^${label}\\s*\\d+$`) });
      await expect(chip).toBeAttached();

      const box = await chip.boundingBox();
      expect(box, `${label} chip should have a layout box`).not.toBeNull();
      expect(box!.x, `${label} chip is clipped off the left edge`).toBeGreaterThanOrEqual(0);
      expect(
        box!.x + box!.width,
        `${label} chip runs past the right edge of a ${viewportWidth}px screen`
      ).toBeLessThanOrEqual(viewportWidth);
    }

    // The chips wrap instead of scrolling: the group is never wider than the
    // space it occupies. This is the half that catches a regression to the
    // old horizontally scrolling strip.
    const overflow = await timeAxis.evaluate(el => el.scrollWidth - el.clientWidth);
    expect(overflow, 'the time filter must wrap, not scroll sideways').toBeLessThanOrEqual(1);
  });

  test('should not have horizontal overflow issues on mobile', async ({ page }) => {
    // The page should not have unwanted horizontal scroll
    const body = page.locator('body');
    const bodyWidth = await body.evaluate(el => el.scrollWidth);
    const viewportWidth = 375;

    // Body should not be significantly wider than viewport
    expect(bodyWidth).toBeLessThanOrEqual(viewportWidth + 20); // Allow small margin
  });
});

test.describe('My Shows Page - Current Status', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
  });

  test('should not display old progress bar with percentages', async ({ page }) => {
    // Old progress bar had "Entry Progress" label
    const oldProgressLabel = page.locator('text=Entry Progress');
    await expect(oldProgressLabel).toHaveCount(0);

    // Should not have percentage displays like "75%"
    const percentageDisplay = page.locator('.myk9-entries-progress-value');
    await expect(percentageDisplay).toHaveCount(0);
  });

  test('should display direct entry status labels if entries exist', async ({ page }) => {
    // Wait for content to load
    await page.waitForTimeout(1000);

    // One card per DOG now (MYK9-482), not one per order, and the rolled-up
    // chip lives in the dog card's action row rather than a badge column.
    // Upcoming shows are rows that open in place (MYK9-3433); the fixture always holds entries,
    // so a missing card is a failure, not a reason to skip the chip checks.
    await openUpcomingShowRows(page);
    const dogCards = page.locator('.myk9-entries-dog-card');
    await expect(dogCards.first(), 'the three-show fixture renders a dog card').toBeVisible();
    const dogCount = await dogCards.count();

    if (dogCount > 0) {
      await expect(page.locator('.entry-status-stepper')).toHaveCount(0);
      // Assert the card carries a status CHIP, not that its text is one of a
      // hand-listed set. The previous whitelist regex drifted from
      // `getEntryStatusBadge` twice over: it omitted "In Ring", which the page
      // plainly renders, and every label added since — and "Scored" never
      // covered "Partially scored" anyway, the capital S stops it matching. It
      // passed only while the first card happened to land in a listed state,
      // then failed on correct UI. Every chip resolves to a descriptor label,
      // so the durable check is that one is there and says something, scoped
      // to the action row so contextual copy elsewhere on the card cannot
      // stand in for it.
      const statusChip = dogCards
        .first()
        .locator('.myk9-entries-dog-card-actions')
        .locator(':scope > *')
        // The chip is the element carrying the entry-family icon; the day
        // check-in button may sit beside it in the same row.
        .filter({ has: page.locator('[data-family="entry"]') })
        .first();
      await expect(statusChip).toBeVisible();
      // Non-empty TEXT, not just a rendered chip: the icon alone would satisfy
      // a container-level emptiness check, leaving a chip whose label span had
      // vanished to pass a test whose whole subject is the label.
      await expect(statusChip).toHaveText(/\S/);
    }
  });
});

// Empty-state behavior is covered at the component layer in
// FirstRunZeroState.test.tsx; the default hermetic fixture intentionally has
// entries (exhibitorFixtureSmoke.spec.ts covers the deliberate zero state).
test.describe('My Shows Page - Context-Aware Messaging', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
  });

  test('should display context-aware status messages for entries', async ({ page }) => {
    await page.waitForTimeout(500);

    const entryCards = page.getByRole('button', { name: /Edit Entry/i });
    const cardCount = await entryCards.count();

    if (cardCount > 0) {
      // Check for context-aware messaging (not just "Last updated: date")
      const pageText = await page.locator('body').innerText();
      // Should have relative time or context (e.g., "Accepted 2 days ago", "Show is today")
      const hasContextualMessage =
        pageText.includes('ago') ||
        pageText.includes('today') ||
        pageText.includes('tomorrow') ||
        pageText.includes('days') ||
        pageText.includes('pending') ||
        pageText.includes('Accepted') ||
        pageText.includes('Submitted');
      expect(hasContextualMessage).toBe(true);
    }
  });
});
