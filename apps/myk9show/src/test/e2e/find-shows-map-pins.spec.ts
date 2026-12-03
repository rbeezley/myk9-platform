import { expect, test, type Page } from '@playwright/test';
import { fulfillRows } from './helpers/postgrestRoute';

// MYK9-2728 / MYK9-2730: Find Shows Map view pins are findable by role and
// name, and a venue holding several shows opens a popup listing each one.
//
// Hermetic: the signed-out shows read is answered from three fixture shows
// (two at one venue, one elsewhere), so the result never depends on seed data.
// The real guest read hides every show of an `is_demo` club, which is all the
// isolated seed holds.

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDay(offsetDays: number) {
  return new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

const SHARED_VENUE = { latitude: 41.2565, longitude: -95.9345, location: 'Omaha, NE' };
const OTHER_VENUE = { latitude: 35.4676, longitude: -97.5164, location: 'Oklahoma City, OK' };

const SHOWS = [
  { id: 'a1a1a1a1-0000-0000-0000-000000000001', name: 'Map Fixture Alpha Trial', ...SHARED_VENUE },
  { id: 'a1a1a1a1-0000-0000-0000-000000000002', name: 'Map Fixture Bravo Trial', ...SHARED_VENUE },
  { id: 'a1a1a1a1-0000-0000-0000-000000000003', name: 'Map Fixture Charlie Trial', ...OTHER_VENUE },
];

function showRow(show: (typeof SHOWS)[number], index: number) {
  return {
    id: show.id,
    name: show.name,
    organization: 'UKC',
    status: 'published',
    online_entries_enabled: true,
    // Entries opened yesterday and close in 60 days: "entries open" in any time zone.
    entry_open_date: isoDay(-1),
    entry_close_date: isoDay(60),
    start_date: isoDay(70 + index),
    end_date: isoDay(71 + index),
    location: show.location,
    latitude: show.latitude,
    longitude: show.longitude,
    club_id: 'b1b1b1b1-0000-0000-0000-000000000001',
    deleted_at: null,
    club: { name: 'Map Fixture Club', address: null, email: null },
    trials: [
      {
        id: `c1c1c1c1-0000-0000-0000-00000000000${index + 1}`,
        name: 'Trial 1',
        date: isoDay(70 + index),
        trial_type: 'scent_work',
        timezone: 'America/Chicago',
      },
    ],
  };
}

async function routeFixtureShows(page: Page) {
  // Every other PostgREST read gets an empty answer so nothing reaches a real backend.
  await page.route('**/rest/v1/**', route => fulfillRows(route, []));
  // Registered later, so it wins for the guest shows list.
  await page.route('**/rest/v1/shows?*', route => {
    if (route.request().method() === 'GET' && route.request().url().includes('clubs')) {
      return fulfillRows(route, SHOWS.map(showRow));
    }
    return fulfillRows(route, []);
  });
  await page.route('**/tile.openstreetmap.org/**', route =>
    route.fulfill({ status: 200, contentType: 'image/png', body: '' })
  );
}

test.describe('Find Shows map pins', () => {
  // The first goto can wait on a cold vite compile.
  test.setTimeout(120000);

  test.beforeEach(async ({ page }) => {
    await routeFixtureShows(page);
    await page.goto('/shows?view=map', { timeout: 60000 });
  });

  test('a single-show pin is found by role and name with its status', async ({ page }) => {
    await expect(
      page.getByRole('button', { name: 'Map Fixture Charlie Trial, entries open' })
    ).toBeVisible({ timeout: 30000 });
  });

  test('every pin has an accessible name', async ({ page }) => {
    const markers = page.locator('.leaflet-marker-icon[role="button"]');
    await expect(markers).toHaveCount(2, { timeout: 30000 });
    for (const marker of await markers.all()) {
      const name = await marker.getAttribute('aria-label');
      expect(name?.trim()).toBeTruthy();
    }
  });

  test('a multi-show venue pin says how many shows and lists each with a View show link', async ({
    page,
  }) => {
    const groupPin = page.getByRole('button', { name: /^2 shows at / });
    await expect(groupPin).toBeVisible({ timeout: 30000 });
    await expect(groupPin).toHaveAccessibleName('2 shows at Omaha, NE');

    await groupPin.click();
    const links = page.locator('.leaflet-popup').getByRole('link', { name: /view show/i });
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveAttribute('href', `/shows/${SHOWS[0].id}`);
    await expect(links.nth(1)).toHaveAttribute('href', `/shows/${SHOWS[1].id}`);
    const popup = page.locator('.leaflet-popup');
    await expect(popup).toContainText('Map Fixture Alpha Trial');
    await expect(popup).toContainText('Map Fixture Bravo Trial');
    await expect(popup).toContainText(/entries open/i);
  });
});
