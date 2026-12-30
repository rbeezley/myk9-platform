import { expect, test } from '@playwright/test';
import { signIn, TEST_USERS } from '../helpers/testUsers';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';

/**
 * Suite category: feature-audit.
 *
 * Club-admin Members roster at phone, tablet and desktop widths (MYK9-2894/2895/3011/3039),
 * signed in as the dedicated club-admin account. Split from clubAdminJourney.spec.ts so Nightly
 * runs it: the nightly workflow gives the isolated stack a throwaway E2E_CLUB_ADMIN_PASSWORD when
 * the repository secret is unset, so this suite never skips there. Locally it still needs the
 * password.
 */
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

      // MYK9-3741: a current secretary is found and labelled, not reported as missing.
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Appoint show secretary' }).click();
      const appoint = page.getByRole('dialog', { name: 'Appoint show secretary' });
      await appoint.getByLabel('Person').fill('Jordan Ellis');
      const appointedRow = appoint.getByRole('button', { name: /Already a show secretary/ });
      await expect(appointedRow).toBeDisabled();
      await expect(appoint.getByRole('button', { name: 'Appoint', exact: true })).toBeDisabled();
      await testInfo.attach('appoint-current-secretary', {
        body: await page.screenshot({ path: testInfo.outputPath('appoint-existing.png') }),
        contentType: 'image/png',
      });
      await appoint.getByLabel('Person').fill('zzzz-no-such-person');
      await expect(appoint.getByText(/No people found\. Check the email/)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('appoint-none.png') });
      await appoint.getByRole('button', { name: 'Cancel', exact: true }).click();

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
