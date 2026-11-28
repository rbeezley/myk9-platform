import { expect, test } from '@playwright/test';
import { signInAsAdmin } from '../helpers/testUsers';

/**
 * Suite category: feature-audit.
 *
 * Club-admin journey beyond CRUD (MYK9-42): membership, officer staffing, and
 * payments. The canonical e2e admin account (testadmin@myk9t.com) holds
 * the club_admin RBAC grant (supabase/seed-demo.sql section 10: "e2e-admin
 * holds the chairman grant" and the club_admin role is granted to the same
 * account), so signInAsAdmin reaches /club-admin/*.
 *
 * That account is also a site_admin, which is fine HERE — these are structural
 * checks of the surface, and they assert nothing about scope. Do not extend this
 * file with "a club admin may not touch club B": e2e-admin passes every such gate
 * through the is_site_admin() branch, so the assertion would pass vacuously. The
 * club-admin-only fixture (TEST_USERS.CLUB_ADMIN, MYK9-137) exists for that, and
 * needs E2E_CLUB_ADMIN_PASSWORD provisioned before it can sign in.
 *
 * Add Member / Assign Officer dialogs (from the header Add menu) are opened and verified, then cancelled
 * without saving — the club roster is shared fixture data other specs and the
 * screenshot-docs guides read from.
 */

test.describe('Club-admin membership + staffing journey', () => {
  test('members tab is one list with an Add menu that opens the Add Member dialog', async ({
    page,
  }) => {
    await signInAsAdmin(page, '/club-admin/members');
    // /club-admin/members redirects to the Members tab of the club page (MYK9-1293).
    await expect(page).toHaveURL(/\/clubs\/[^/?]+\?.*tab=members/, { timeout: 20_000 });

    // One list (MYK9-2364): the manager has no sub-tab strip of its own.
    const clubPageTabs = page
      .getByRole('tablist')
      .filter({ has: page.getByRole('tab', { name: /Upcoming Shows/ }) });
    await expect(clubPageTabs.getByRole('tab', { name: /^Members/ })).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Member management' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Add member' }).click();
    await expect(page.getByText('Add Member', { exact: true }).last()).toBeVisible();
    await expect(page.getByText('Person', { exact: true })).toBeVisible();
    await expect(page.getByText('Membership Type', { exact: true })).toBeVisible();

    // Cancel — this is a structural check of the staffing surface, not a
    // roster mutation.
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('Add > Add officer by name shows the Assign Officer dialog with a position field', async ({
    page,
  }) => {
    await signInAsAdmin(page, '/club-admin/members');
    await expect(page).toHaveURL(/\/clubs\/[^/?]+\?.*tab=members/, { timeout: 20_000 });

    const addMenu = page.getByRole('button', { name: 'Add', exact: true });
    await expect(addMenu).toBeVisible({ timeout: 15_000 });
    await addMenu.click();
    await page.getByRole('menuitem', { name: 'Add officer by name' }).click();

    await expect(page.getByText('Assign Officer', { exact: true }).last()).toBeVisible();
    await expect(page.getByLabel('Position')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('club payments tab loads for the club admin', async ({ page }) => {
    await signInAsAdmin(page, '/club-admin/payments');
    await expect(page).toHaveURL(/\/clubs\/[^/?]+\?.*tab=payments/, { timeout: 20_000 });

    await expect(page.getByRole('tab', { name: 'Payments' })).toHaveAttribute(
      'aria-selected',
      'true',
      { timeout: 20_000 }
    );
    await expect(page.getByText(/Your club receives 100% of entry fees\./i)).toBeVisible({
      timeout: 20_000,
    });
  });
});
