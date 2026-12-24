import { expect, test, type Page } from '@playwright/test';
import { fulfillRows } from './helpers/postgrestRoute';

/**
 * MYK9-3383: on a cancelled show's Monogram page, the "This show was cancelled." box ran into the
 * "See classes" link beside it. Each needs its own line. jsdom has no layout, so this is
 * measured in a real browser. Hermetic: every PostgREST read is answered from the fixture below.
 */
const SHOW_ID = 'd4d4d4d4-0000-0000-0000-000000000001';
const CLUB_ID = 'd4d4d4d4-0000-0000-0000-000000000002';

const TRIAL = {
  id: 'd4d4d4d4-0000-0000-0000-000000000010',
  show_id: SHOW_ID,
  name: 'Trial 1',
  trial_number: '1',
  date: '2099-02-05',
  timezone: 'America/Chicago',
  registry_id: 'AKC',
  trial_type: 'Scent Work',
  status: 'upcoming',
  deleted_at: null,
  display_order: 1,
};

const CLASS = {
  id: 'd4d4d4d4-0000-0000-0000-000000000100',
  trial_id: TRIAL.id,
  name: 'Container Novice',
  element: 'Container',
  level: 'Novice',
  section: null,
  status: 'scheduled',
  entry_fee: 30,
  deleted_at: null,
  judge_assignments: [],
};

const SHOW = {
  id: SHOW_ID,
  name: 'Heartland Scent Work Classic',
  organization: 'AKC',
  status: 'cancelled',
  style: 'monogram',
  landing_style: 'monogram',
  online_entries_enabled: true,
  entry_open_date: '2099-01-04',
  entry_close_date: '2099-01-29',
  start_date: '2099-02-05',
  end_date: '2099-02-05',
  location: 'Tulsa, OK',
  venue_name: 'Heartland Hall',
  address: '100 Dog Show Lane',
  city: 'Tulsa',
  state: 'OK',
  club_id: CLUB_ID,
  deleted_at: null,
  experience_is_published: false,
  experience_published_style: null,
  club: { id: CLUB_ID, name: 'Heartland Scent Work Club', logo_url: null, accent_color: null },
  trials: [{ ...TRIAL, class: [CLASS] }],
};

async function openCancelledShow(page: Page) {
  // Later routes win, so the catch-all goes first.
  await page.route('**/rest/v1/**', route => fulfillRows(route, []));
  await page.route('**/rest/v1/shows?*', route => fulfillRows(route, [SHOW]));
  await page.route('**/rest/v1/trials?*', route => fulfillRows(route, [TRIAL]));
  await page.route('**/rest/v1/classes?*', route => fulfillRows(route, [CLASS]));
  await page.goto(`/shows/${SHOW_ID}`, { waitUntil: 'domcontentloaded' });
}

test.use({ serviceWorkers: 'block' });

for (const width of [375, 1280]) {
  test(`cancelled Monogram hero @ ${width}: the notice and the classes link do not collide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openCancelledShow(page);

    const hero = page.locator('.mg-hero__inner');
    const notice = hero.locator('p', { hasText: 'This show was cancelled.' });
    const link = hero.getByTestId('see-classes-link');
    await expect(notice).toBeVisible({ timeout: 30000 });
    await expect(link).toBeVisible();

    // Read both boxes in ONE frame. The page slides up as it enters, so two boundingBox() calls
    // see it at two heights and the gap comes out short by however far it moved between them.
    const [noticeBox, linkBox] = await hero.evaluate(element =>
      ['.mg-hero__notice', '[data-testid="see-classes-link"]'].map(selector => {
        const { x, y, width, height } = element.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      })
    );
    for (const box of [noticeBox!, linkBox!]) {
      expect(box.width).toBeGreaterThan(1);
      expect(box.height).toBeGreaterThan(1);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    // The link starts on a line below the box, with room between them: 12px on a phone by design.
    // Half a pixel of slack for floating-point noise mid-slide.
    expect(linkBox!.y - (noticeBox!.y + noticeBox!.height)).toBeGreaterThanOrEqual(11.5);
  });
}
