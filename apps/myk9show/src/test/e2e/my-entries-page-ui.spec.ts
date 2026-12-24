import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signInAsExhibitor } from './helpers/testUsers';
import {
  entriesAcrossThreeShows,
  FIXTURE_PAST_SHOW_NAME,
  FIXTURE_SECOND_SHOW_NAME,
  FIXTURE_SHOW_NAME,
  installExhibitorFixture,
} from './helpers/exhibitorFixture';
import { exhibitorNav } from './helpers/exhibitorNav';
import { openUpcomingShowRows, pastShowsToggle } from './helpers/myShowsRows';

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
  // Three shows: two upcoming, one completed.
  await installExhibitorFixture(page, { entries: entriesAcrossThreeShows() });
  await signInAsExhibitor(page, '/exhibitor/entries');
}

// Helper to navigate to My Shows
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
  // (`toHaveCount(0)`) is made against a loaded page, never an empty shell.
  await expect(page.getByTestId('entries-filter-section')).toBeVisible({ timeout: 15000 });
}

test.describe('My Shows Page - Fake Trend Data Removal', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
  });

  test('should not display hardcoded trend percentages', async ({ page }) => {
    // `navigateToMyShows` already waited for the loaded page (the show list),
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

test.describe('My Shows Page - No filter strip (MYK9-3433)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  const filterRows = (page: Page) =>
    page.getByRole('radiogroup', { name: /filter by (time|entry status)/i });

  test('shows no When or Status filters: the page sections do that job', async ({ page }) => {
    await navigateToMyShows(page);
    await expect(filterRows(page)).toHaveCount(0);
    await expect(page.locator('[role="tablist"]')).toHaveCount(0);
  });

  test('an old ?tab= / ?status= link opens the whole page, not a narrowed one', async ({
    page,
  }) => {
    await navigateToMyShows(page, '?tab=completed&status=pending');
    await expect(filterRows(page)).toHaveCount(0);
    // Both upcoming shows are listed, and the finished one sits in Past shows: nothing narrowed.
    const list = page.getByTestId('entries-filter-section');
    for (const name of [FIXTURE_SHOW_NAME, FIXTURE_SECOND_SHOW_NAME]) {
      await expect(list.getByText(name, { exact: true }).first()).toBeVisible();
    }
    const past = pastShowsToggle(page);
    await expect(past).toBeVisible();
    // The fixture has exactly one finished show.
    await expect(past).toHaveAccessibleName(/^1 show\b/);
    if ((await past.getAttribute('aria-expanded')) !== 'true') await past.click();
    await expect(list.getByText(FIXTURE_PAST_SHOW_NAME, { exact: true }).first()).toBeVisible();
  });
});

test.describe('My Shows Page - Mobile', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE size

  test.beforeEach(async ({ page }) => {
    await login(page);
    await navigateToMyShows(page);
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

    // One entry per DOG (MYK9-482), not one per order. Upcoming shows are rows that open in place
    // to one line per dog with its status word (MYK9-3433 step 4b); a show on today keeps its dog
    // card with the rolled-up chip. The fixture always holds entries, so a missing dog is a
    // failure, not a reason to skip the status checks.
    await openUpcomingShowRows(page);
    const dogs = page.locator('.myk9-entries-dog-card, [data-testid="my-show-dog-line"]');
    await expect(dogs.first(), 'the three-show fixture renders a dog').toBeVisible();
    await expect(page.locator('.entry-status-stepper')).toHaveCount(0);

    // Assert each dog says a status, not that its text is one of a hand-listed set: a whitelist
    // drifted from `getEntryStatusBadge` twice. Non-empty TEXT, not just a rendered element, so a
    // chip whose label span vanished cannot pass a test whose whole subject is the label.
    const lineStatus = page.getByTestId('my-show-dog-line-status').first();
    if ((await page.getByTestId('my-show-dog-line').count()) > 0) {
      await expect(lineStatus).toBeVisible();
      await expect(lineStatus).toHaveText(/\S/);
    }
    const cards = page.locator('.myk9-entries-dog-card');
    if ((await cards.count()) > 0) {
      // Scoped to the card's action row, so contextual copy elsewhere cannot stand in for it.
      const statusChip = cards
        .first()
        .locator('.myk9-entries-dog-card-actions')
        .locator(':scope > *')
        .filter({ has: page.locator('[data-family="entry"]') })
        .first();
      await expect(statusChip).toBeVisible();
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
