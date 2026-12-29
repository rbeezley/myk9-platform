import { expect, test } from '@playwright/test';
import { signInAsAdmin } from '../helpers/testUsers';
import { expectNoHorizontalOverflow } from '../helpers/horizontalOverflow';

/**
 * MYK9-960: /admin/help and every /admin/permissions tab scrolled sideways at
 * a 375px phone (document scrollWidth 496 and 522). A wide table may scroll
 * inside its own container; the page itself must never scroll sideways.
 */
const PHONE = { width: 375, height: 900 } as const;
const DESKTOP = { width: 1280, height: 900 } as const;

const ROUTES = [
  { name: 'help', path: '/admin/help', ready: /Page Directory/ },
  { name: 'permissions overview', path: '/admin/permissions', ready: /Roles & Permissions/ },
  {
    name: 'permissions assignments',
    path: '/admin/permissions?tab=assignments',
    ready: /Assignments/,
  },
  {
    name: 'permissions inventory',
    path: '/admin/permissions?tab=permissions',
    ready: /Permission Inventory/,
  },
  { name: 'permissions audit', path: '/admin/permissions?tab=audit', ready: /Audit/ },
] as const;

test.describe('Admin Help and Permissions fit a phone', () => {
  test('page never scrolls sideways at 375px and desktop stays within its viewport', async ({
    page,
  }) => {
    // Ten full page loads (5 routes x 2 viewports) after one sign-in.
    test.setTimeout(180_000);
    await page.setViewportSize(PHONE);
    await signInAsAdmin(page, '/admin/help');

    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      for (const route of ROUTES) {
        await page.goto(route.path);
        await expect(page.getByText(route.ready).first()).toBeVisible();
        // Measure the loaded page, not its skeleton: the wide tables only
        // exist once the data has arrived.
        await page.waitForLoadState('networkidle');
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        const widths = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
        }));
        test.info().annotations.push({
          type: 'scrollWidth',
          description: `${viewport.width}px ${route.name}: ${widths.scroll}`,
        });
        expect
          .soft(widths.scroll, `${route.name} at ${viewport.width}px`)
          .toBeLessThanOrEqual(widths.inner);
      }
    }
  });

  // MYK9-2564: the role page scrolled sideways at 400px on every tab (a header
  // title that did not wrap) and further on the Grid tab (a fixed 300px
  // permission column). Read-only: it only opens the page and its tabs.
  test('role page never scrolls sideways at 400px on any tab', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 400, height: 900 });
    await signInAsAdmin(page, '/admin/permissions');
    await expect(page.getByText(/Roles & Permissions/).first()).toBeVisible();
    await page
      .getByRole('link', { name: /^Secretary/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/admin\/permissions\/roles\/[^/?]+/);

    // The loading skeleton is narrow and has no aria-busy, so each tab is
    // measured only once the role's own heading and that tab are on screen.
    const tabs = [
      { id: 'editor', label: /^Permission(s| Editor)$/ },
      { id: 'grid', label: /^Permission Grid$/ },
      { id: 'inheritance', label: /^Inheritance$/ },
      { id: 'summary', label: /^Summary$/ },
    ];
    const rolePath = page.url().split('?')[0];
    for (const tab of tabs) {
      await page.goto(`${rolePath}?tab=${tab.id}`);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { level: 1, name: /Secretary/ })).toBeVisible();
      await expect(page.getByRole('tab', { name: tab.label, selected: true })).toBeVisible();
      await expect(page.getByRole('tabpanel')).toBeVisible();
      await expectNoHorizontalOverflow(page, `role page ${tab.id} tab at 400px`);
    }
  });
});

// MYK9-3744: three mock-test questions looked like one ticket, and the access
// link ran past its button. The tickets are served by the test, so nothing is
// written to the shared database.
const QUEUE_VIEWPORTS = [PHONE, { width: 820, height: 900 }, { width: 1440, height: 900 }] as const;

const SENDER_ID = '99999999-9999-4999-8999-999999999999';

const QUEUE_TICKETS = [1, 2, 3].map(number => ({
  id: `00000000-0000-4000-8000-00000000000${number}`,
  owner_id: SENDER_ID,
  subject: `Mock test · Closing question ${number}: How did closing the show feel compared to how you do it now?`,
  status: 'open',
  is_show_day_priority: number === 1,
  diagnostics: {
    kind: 'mock-test',
    user: { authUserId: SENDER_ID, databaseUserId: null, role: 'secretary' },
    route: null,
    context: { showId: null, trialId: null, entryId: null },
    connectivity: { online: true, replication: {} },
    clientErrors: [],
  },
  show_id: null,
  question_tag: null,
  created_at: '2026-12-01T12:00:00.000Z',
  updated_at: '2026-12-01T12:00:00.000Z',
}));

/**
 * True when both ends of `text` are what the browser actually paints there. A hit test answers for
 * clipping, covering and off-screen positions at once, so no box arithmetic is needed.
 */
function paintedInSubject(row: Element, text: string): boolean {
  row.scrollIntoView({ block: 'center' });
  const subject = row.firstElementChild as HTMLElement;
  const walker = document.createTreeWalker(subject, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const start = node.textContent?.indexOf(text) ?? -1;
    if (start < 0) continue;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + text.length);
    const rects = Array.from(range.getClientRects());
    return (
      rects.length > 0 &&
      rects.every(rect =>
        [rect.left + 1, rect.right - 1].every(x =>
          subject.contains(document.elementFromPoint(x, rect.top + rect.height / 2))
        )
      )
    );
  }
  return false;
}

test.describe('Admin Support Inbox queue fits every width', () => {
  test('similar tickets stay distinct and the access link stays inside its button', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.route('**/rest/v1/support_tickets?*', route =>
      route.fulfill({ json: QUEUE_TICKETS })
    );
    await page.route('**/rest/v1/support_ticket_messages?*', route => route.fulfill({ json: [] }));
    await page.route(
      url => url.pathname.endsWith('/rest/v1/people') && url.search.includes('auth_user_id=in.'),
      route =>
        route.fulfill({
          json: [
            {
              id: '88888888-8888-4888-8888-888888888888',
              auth_user_id: SENDER_ID,
              first_name: 'Alexandria-Catherine',
              last_name: 'Vanderbilt-Montgomery',
              email: 'long.sender@example.com',
            },
          ],
        })
    );
    await page.setViewportSize(PHONE);
    await signInAsAdmin(page, '/admin/support');

    for (const viewport of QUEUE_VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto('/admin/support');
      for (const number of [1, 2, 3]) {
        const row = page.getByRole('button', { name: new RegExp(`Closing question ${number}:`) });
        await expect(row).toBeVisible();
        // The question number is on screen, not clipped away by the two-line clamp.
        expect(
          await row.evaluate(paintedInSubject, `Closing question ${number}:`),
          `question ${number} at ${viewport.width}px`
        ).toBe(true);
      }
      await expect(
        page.locator('button[aria-current="true"]').filter({ hasText: 'Closing question' })
      ).toHaveCount(1);

      const access = page.getByRole('link', { name: /^Open user access for Alexandria/ });
      await expect(access).toBeVisible();
      expect(
        await access.evaluate(element => element.scrollWidth - element.clientWidth),
        `access link at ${viewport.width}px`
      ).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page, `support inbox at ${viewport.width}px`);
      await page.screenshot({ path: `test-results/support-inbox-${viewport.width}.png` });
    }
  });
});
