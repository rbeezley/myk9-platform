import { expect, test, type Page } from '@playwright/test';
import { signInAsAdmin } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';

const SEEDED_CLUB_ID = 'dededede-0000-0000-0000-000000000001';
const SEEDED_CLUB_NAME = 'Heartland Scent Work Club';
const MISSING_CLUB_ID = 'dededede-0000-0000-0000-000000000099';

function installRuntimeGuards(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * MYK9-952: the seeded clubs are demo fixtures (clubs.is_demo), so the GUEST
 * directory leaves them out while a direct link still opens them. The result
 * count is the positive control: it renders only once the server read has
 * landed, so the absence check below cannot pass on a page still loading.
 */
async function expectGuestDirectoryWithoutSeedClub(page: Page): Promise<void> {
  await page.goto('/clubs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Clubs', level: 1 })).toBeVisible();
  await expect(page.getByText(/^Showing (all )?\d+( of \d+)? clubs?\.$/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(SEEDED_CLUB_NAME, { exact: true })).toHaveCount(0);
}

test.describe('club surface integrity — read-only', () => {
  test('guest browse and valid/invalid detail routes reach terminal states', async ({ page }) => {
    const errors = installRuntimeGuards(page);
    await expectGuestDirectoryWithoutSeedClub(page);
    await expectNoHorizontalOverflow(page);

    await page.goto(`/clubs/${SEEDED_CLUB_ID}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: SEEDED_CLUB_NAME, level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page).toHaveURL(`/clubs/${SEEDED_CLUB_ID}`);
    // Contact links live on About; the card has no ⋮ (CRUD standard decision 6).
    await expect(page.getByRole('button', { name: 'Club options' })).toHaveCount(0);

    await page.goto(`/clubs/${MISSING_CLUB_ID}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Club Not Found' })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Back to Clubs' }).click();
    await expect(page).toHaveURL('/clubs');
    await page.goBack();
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('authenticated profile tabs keep URL and panel state aligned, old Branding links fall back to Shows', async ({
    page,
  }) => {
    const errors = installRuntimeGuards(page);
    await signInAsAdmin(page, `/clubs/${SEEDED_CLUB_ID}`);
    await expect(page.getByRole('heading', { name: SEEDED_CLUB_NAME, level: 1 })).toBeVisible({
      timeout: 30_000,
    });

    const clubTabs = page.getByRole('tablist', { name: 'Club sections' });
    // MYK9-3003: one row of four tabs (Shows, Members, Payments for admins, About), counts in the
    // tabs, no statistic cards and no Branding tab.
    await expect(clubTabs.getByRole('tab', { name: 'Branding' })).toHaveCount(0);
    for (const tab of ['About', 'Members']) {
      await clubTabs.getByRole('tab', { name: tab }).click();
      await expect(page).toHaveURL(new RegExp(`\\/clubs\\/[^?]+\\?tab=${tab.toLowerCase()}$`));
      await expect(clubTabs.getByRole('tab', { name: tab })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    }

    await clubTabs.getByRole('tab', { name: 'Shows' }).click();
    await expect(page).toHaveURL(`/clubs/${SEEDED_CLUB_ID}`);
    await expect(clubTabs.getByRole('tab', { name: 'Shows' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByRole('button', { name: /^Upcoming \(/ })).toBeVisible();

    // An old ?tab=branding link lands on Shows instead of a blank panel.
    await page.goto(`/clubs/${SEEDED_CLUB_ID}?tab=branding`);
    await expect(clubTabs.getByRole('tab', { name: 'Shows' })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    const membersTab = clubTabs.getByRole('tab', { name: 'Members' });
    await membersTab.focus();
    await membersTab.press('Enter');
    await expect(page).toHaveURL(/\/clubs\/[^?]+\?tab=members$/);
    await expect(membersTab).toHaveAttribute('aria-selected', 'true');
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('My Club navigation never emits a dead link for the seeded account', async ({ page }) => {
    const errors = installRuntimeGuards(page);
    await signInAsAdmin(page, '/club-admin/members');
    await expect(
      page
        .getByRole('button', { name: 'Add', exact: true })
        .or(page.getByText(/More than one club is linked|couldn.t verify your club access/i))
    ).toBeVisible({
      timeout: 30_000,
    });

    // On desktop My Club is a rail link to the club page (MYK9-1293); the drawer lists Club Profile.
    const profileLink = page
      .getByRole('link', { name: 'My Club' })
      .or(page.getByRole('link', { name: 'Club Profile' }))
      .first();
    if (await profileLink.isVisible().catch(() => false)) {
      await expect(profileLink).toHaveAttribute('href', `/clubs/${SEEDED_CLUB_ID}`);
      await profileLink.click();
      await expect(page).toHaveURL(`/clubs/${SEEDED_CLUB_ID}`);
    } else {
      await expect(
        page.getByText(/More than one club is linked|couldn.t verify your club access/i)
      ).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('payment setup is actionable only after club context validation', async ({ page }) => {
    const errors = installRuntimeGuards(page);
    await signInAsAdmin(page, '/club-admin/payments');
    // The old route redirects to the Payments tab of the admin's club page (MYK9-1293).
    await expect(page).toHaveURL(new RegExp(`/clubs/${SEEDED_CLUB_ID}\\?.*tab=payments`), {
      timeout: 30_000,
    });
    await expect(page.getByRole('tab', { name: 'Payments' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByText(/Your club receives 100% of entry fees\./i)).toBeVisible({
      timeout: 30_000,
    });

    // Account state varies by fixture; when no account is connected, the setup dialog is
    // dismissible and nothing starts without "Continue to Stripe".
    const connectButton = page.getByRole('button', { name: 'Connect bank account' });
    if ((await connectButton.count()) > 0) {
      await connectButton.click();
      await expect(page.getByText(/before you start/i)).toBeVisible();

      const notNow = page.getByRole('button', { name: 'Not now' });
      await notNow.focus();
      await notNow.press('Enter');
      await expect(page.getByText(/before you start/i)).not.toBeVisible();
      await expect(connectButton).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});

test.describe('club surface integrity — 375px re-walk', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('guest browse and detail remain usable without horizontal overflow', async ({ page }) => {
    const errors = installRuntimeGuards(page);
    await expectGuestDirectoryWithoutSeedClub(page);
    await expectNoHorizontalOverflow(page);

    await page.goto(`/clubs/${SEEDED_CLUB_ID}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: SEEDED_CLUB_NAME, level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});
