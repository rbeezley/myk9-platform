import { expect, test } from '@playwright/test';
import { signIn, signInAsAdmin, TEST_USERS } from '../helpers/testUsers';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';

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
      .filter({ has: page.getByRole('tab', { name: /^Shows/ }) });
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

  // MYK9-3004: a My Club link lands with the selected task on screen, before Playwright's own
  // auto-scroll could hide a miss, so every assertion here is toBeInViewport.
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 820, height: 1024 },
    { width: 1440, height: 800 },
  ]) {
    for (const task of ['members', 'payments'] as const) {
      test(`/club-admin/${task} lands on the ${task} task at ${viewport.width}px`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await signInAsAdmin(page, `/club-admin/${task}`);
        await expect(page).toHaveURL(new RegExp(`/clubs/[^/?]+\\?.*tab=${task}`), {
          timeout: 20_000,
        });
        const heading = page.getByRole('heading', { name: new RegExp(`${task}$`, 'i'), level: 2 });
        await expect(heading).toBeVisible({ timeout: 15_000 });
        // The panel names the club, and its first action or status is on screen on arrival.
        await expect(heading).toBeInViewport();
        // Landed near the top, not merely somewhere on screen (the strip sits under the app bar).
        await expect
          .poll(async () => (await heading.boundingBox())?.y ?? Infinity, { timeout: 10_000 })
          .toBeLessThan(viewport.height / 2);
        if (task === 'members') {
          await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeInViewport();
        } else {
          await expect(
            page.getByText(/How (your|this) club receives entry fees/).first()
          ).toBeInViewport();
        }
      });
    }
  }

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

// MYK9-2894/2895: real Members surface, dedicated club admin, no shared writes.
test.describe('Club-admin responsive Members', () => {
  test.skip(!process.env.E2E_CLUB_ADMIN_PASSWORD, 'Needs E2E_CLUB_ADMIN_PASSWORD');

  test.beforeEach(async ({ page }) => {
    await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
    // STABLE roster reads missing from the common audit allowlist (MYK9-1980).
    // Only these reads may bypass that guard; mutation RPCs remain blocked.
    for (const rpc of [
      'get_club_show_managers',
      'list_club_membership_requests',
      'list_club_role_requests',
      'get_club_admins',
      'get_visible_person_roles',
      'get_club_officials',
    ]) {
      await page.route(`**/rest/v1/rpc/${rpc}`, route => route.continue());
    }
  });

  for (const viewport of [
    { width: 375, height: 812 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    // MYK9-3011: the My Club sidebar is open here, so the roster pane is far narrower than the
    // viewport; the table must drop columns by its own width, not scroll Actions out of view.
    { width: 820, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    test(`responsive roster stays contained at ${viewport.width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await signIn(
        page,
        TEST_USERS.CLUB_ADMIN.email,
        TEST_USERS.CLUB_ADMIN.password,
        '/club-admin/members'
      );
      const table = page.getByRole('table');
      await expect(table.getByRole('row')).toHaveCount(6);
      await expect(
        table
          .getByRole('row')
          .filter({ hasText: 'Jordan Ellis' })
          .getByText('Show secretary', { exact: true })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // MYK9-3011: each row's action button is on screen beside its name with no table scrolling.
      const actions = table.getByRole('button', { name: 'Actions for Jordan Ellis' });
      // Bring the row on screen vertically only, in whichever pane scrolls (window or the detail
      // pane): the name cell sits at the table's left edge, so inline "nearest" never pans it.
      await actions.evaluate(el => {
        el.closest('tr')!
          .querySelector('td')!
          .scrollIntoView({ block: 'center', inline: 'nearest' });
      });
      expect(await table.evaluate(el => el.parentElement!.scrollLeft)).toBe(0);
      // No hidden overflow at all: every column that is shown fits inside the roster pane.
      expect(
        await table.evaluate(el => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)
      ).toBeLessThanOrEqual(1);
      await expect(actions).toBeInViewport({ ratio: 1 });
      if (viewport.width < 768)
        await expect(actions.getByText('Actions', { exact: true })).toBeVisible();
      await actions.click();
      await expect(page.getByRole('menuitem', { name: 'Revoke show secretary' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect.poll(() => page.evaluate(() => window.scrollX)).toBe(0);
      await page.getByPlaceholder('Search people').fill('Jordan');
      await expect(table.getByRole('row')).toHaveCount(2);
      await page.getByPlaceholder('Search people').fill('');
      await expect(table.getByRole('row')).toHaveCount(6);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Add member', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Add Member' })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await table.evaluate(el => {
        el.parentElement!.scrollLeft = 0;
      });
      await table.scrollIntoViewIfNeeded();
      await testInfo.attach('members-roster', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });

    test(`responsive requests remain readable at ${viewport.width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      // Browser-local read response: ordinary and long content; no fixture writes.
      await page.route('**/rest/v1/rpc/list_club_membership_requests', route =>
        route.fulfill({
          json: [
            {
              id: 'short-request',
              requester_name: 'Mary Ginter',
              requester_email: 'mary@example.com',
              requester_note: 'I am a full member',
            },
            {
              id: 'long-request',
              requester_name: 'Alexandria Montgomery-Wellington',
              requester_email: 'alexandria.montgomery.wellington.membership@example.com',
              requester_note:
                'I would like to help welcome new members and volunteer at upcoming scent work trials. Please let me know where I can help with registration and setup.',
            },
          ].map(request => ({
            ...request,
            club_id: 'dededede-0000-0000-0000-000000000001',
            person_id: request.id,
            status: 'pending',
            created_at: '2026-10-01T12:00:00Z',
          })),
        })
      );
      await signIn(
        page,
        TEST_USERS.CLUB_ADMIN.email,
        TEST_USERS.CLUB_ADMIN.password,
        '/club-admin/members'
      );
      for (const name of ['Mary Ginter', 'Alexandria Montgomery-Wellington']) {
        const row = page
          .getByRole('listitem')
          .filter({ has: page.getByText(name, { exact: true }) });
        await expect(row).toBeVisible();
        const geometry = await row.evaluate(el => {
          const text = el.firstElementChild!;
          const actions = el.lastElementChild!;
          const t = text.getBoundingClientRect(),
            a = actions.getBoundingClientRect();
          return {
            width: t.width,
            available: el.clientWidth - 32,
            overlap: t.right > a.left && t.bottom > a.top && t.top < a.bottom,
            overflow: el.scrollWidth - el.clientWidth,
          };
        });
        expect(geometry.width).toBeGreaterThanOrEqual(Math.min(256, geometry.available) - 1);
        expect(geometry.overlap).toBe(false);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        await expect(row.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
        await row.getByRole('button', { name: 'Deny', exact: true }).click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toContainText(name);
        await dialog.getByRole('button', { name: 'Keep pending' }).click();
        await expect(dialog).toBeHidden();
        await expect(row).toBeVisible();
      }
      await expectNoHorizontalOverflow(page);
      await page.getByRole('heading', { name: 'Membership requests' }).scrollIntoViewIfNeeded();
      await testInfo.attach('membership-requests', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });
  }
});
