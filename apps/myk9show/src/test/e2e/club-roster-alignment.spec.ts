import { expect, test, type Page } from '@playwright/test';
import { signInAsAdmin } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';

const SEEDED_CLUB_ID = 'dededede-0000-0000-0000-000000000001';
const SEEDED_CLUB_NAME = 'Heartland Scent Work Club';

function installRuntimeGuards(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function readRosterNames(page: Page): Promise<string[]> {
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
  return (
    await page.locator('tbody tr').evaluateAll(rows =>
      rows
        .filter(row => row.querySelector('td:nth-child(4)')?.textContent?.trim() === 'Active')
        .map(row =>
          row
            .querySelector('td:first-child')
            ?.textContent?.replace(/Show secretary/g, '')
            .trim()
        )
        .filter((name): name is string => Boolean(name))
    )
  ).sort();
}

async function readProfileRoster(page: Page): Promise<{ count: number; names: string[] }> {
  await page.goto(`/clubs/${SEEDED_CLUB_ID}?tab=members`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: SEEDED_CLUB_NAME, level: 1 })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('tab', { name: 'Members' })).toHaveAttribute('aria-selected', 'true');

  // MYK9-3003: the count rides the Members tab; the statistic cards are gone.
  const membersTab = page.getByRole('tab', { name: /^Members/ });
  // The count appears once the roster has been read, a moment after the tab itself.
  await expect(membersTab).toHaveText(/\d/, { timeout: 30_000 });
  const cardText = await membersTab.innerText();
  const count = Number(cardText.match(/\b\d+\b/)?.[0]);
  const names = await readRosterNames(page);

  expect(Number.isNaN(count), `profile count was not numeric: ${cardText}`).toBe(false);
  return { count, names };
}

async function readManagementRoster(page: Page): Promise<{ count: number; names: string[] }> {
  await page.goto('/club-admin/members', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible({
    timeout: 30_000,
  });

  const badge = page.getByText(/^\d+ active members?$/).first();
  const badgeText = await badge.innerText();
  const count = Number(badgeText.match(/\b\d+\b/)?.[0]);
  const names = (
    await page.locator('tbody tr').evaluateAll(rows =>
      rows
        .filter(row => row.querySelector('td:nth-child(4)')?.textContent?.trim() === 'Active')
        .map(row =>
          row
            .querySelector('td:first-child')
            ?.textContent?.replace(/Show secretary/g, '')
            .trim()
        )
        .filter((name): name is string => Boolean(name))
    )
  ).sort();

  expect(Number.isNaN(count), `management count was not numeric: ${badgeText}`).toBe(false);
  return { count, names };
}

async function runRosterAlignmentProof(page: Page): Promise<void> {
  const errors = installRuntimeGuards(page);
  await signInAsAdmin(page, `/clubs/${SEEDED_CLUB_ID}`);

  const profile = await readProfileRoster(page);
  await expectNoHorizontalOverflow(page);

  const management = await readManagementRoster(page);
  await expectNoHorizontalOverflow(page);

  expect(profile).toEqual(management);
  expect(errors).toEqual([]);
}

test.describe('club roster alignment — authenticated seeded club', () => {
  test('profile and management show the same active count and rows at desktop', async ({
    page,
  }) => {
    await runRosterAlignmentProof(page);
  });
});

test.describe('club roster alignment — authenticated seeded club at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('profile and management show the same active count and rows on mobile', async ({ page }) => {
    await runRosterAlignmentProof(page);
  });
});
