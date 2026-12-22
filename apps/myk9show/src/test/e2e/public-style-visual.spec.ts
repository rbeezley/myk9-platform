import { expect, test, type Page, type Route } from '@playwright/test';
import { fulfillRows } from './helpers/postgrestRoute';

/**
 * MYK9-3366: full-page pictures of the public show page in all eight styles, at desktop and phone
 * width, so a change to one style (or to a shared component) shows up in any other it touches.
 *
 * No PNGs are committed, because font rendering differs between machines. Run it through
 * `bash scripts/qa/public-style-visual.sh [base-ref]`, which makes the baselines from the base
 * commit and compares this checkout with them on the same machine. Skipped otherwise.
 *
 * Hermetic: every PostgREST read is answered from the fixture below, and the clock is fixed.
 */
const STYLES = [
  'monogram',
  'headline',
  'heritage',
  'banner',
  'gazette',
  'magazine',
  'poster',
  'fieldGuide',
] as const;
type ShowStyle = (typeof STYLES)[number];

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const;

/** Entries are open at this instant. */
const NOW = new Date('2027-01-12T18:00:00Z');
const SHOW_ID = 'c3c3c3c3-0000-0000-0000-000000000001';
const CLUB_ID = 'c3c3c3c3-0000-0000-0000-000000000002';

const TRIALS = ['2027-02-05', '2027-02-06'].map((date, index) => ({
  id: `c3c3c3c3-0000-0000-0000-00000000001${index}`,
  show_id: SHOW_ID,
  name: `Trial ${index + 1}`,
  trial_number: String(index + 1),
  date,
  timezone: 'America/Chicago',
  registry_id: 'AKC',
  trial_type: 'Scent Work',
  status: 'upcoming',
  deleted_at: null,
  display_order: index + 1,
}));

const CLASSES = TRIALS.flatMap((trial, t) =>
  ['Container', 'Interior'].flatMap((element, e) =>
    ['Novice', 'Advanced'].map((level, l) => ({
      id: `c3c3c3c3-0000-0000-0000-0000000${t}${e}${l}00`,
      trial_id: trial.id,
      name: `${element} ${level}`,
      element,
      level,
      section: null,
      status: 'scheduled',
      entry_fee: 30,
      deleted_at: null,
      judge_assignments: [],
    }))
  )
);

function showRow(style: ShowStyle) {
  return {
    id: SHOW_ID,
    name: 'Heartland Scent Work Classic',
    organization: 'AKC',
    status: 'published',
    style,
    landing_style: style,
    online_entries_enabled: true,
    entry_open_date: '2027-01-04',
    entry_close_date: '2027-01-29',
    start_date: '2027-02-05',
    end_date: '2027-02-06',
    location: 'Tulsa, OK',
    venue_name: 'Heartland Hall',
    address: '100 Dog Show Lane',
    city: 'Tulsa',
    state: 'OK',
    pre_entry_fee: 30,
    day_of_show_fee: 35,
    club_id: CLUB_ID,
    deleted_at: null,
    experience_is_published: true,
    experience_published_style: style,
    experience_published_content: {
      org: 'AKC',
      style,
      generatedAt: '',
      narratives: {},
      supplemental: {
        coverImageUrl: '/hero-ziva-tera-800.jpg',
        hospitalityNotes: 'Coffee and doughnuts both mornings.',
        awardsDescription: 'Rosettes for first through fourth place.',
        additionalNotes: 'Crate inside only where marked.',
        accommodations: [{ name: 'Sample Inn', address: '200 Example Road, Tulsa', phone: '' }],
        vetClinic: { name: 'Example Vet', address: '48 Placeholder Street', phone: '555-010-0177' },
      },
      outputs: {},
    },
    club: { id: CLUB_ID, name: 'Heartland Scent Work Club', logo_url: null, accent_color: null },
    trials: TRIALS.map(trial => ({
      ...trial,
      class: CLASSES.filter(row => row.trial_id === trial.id),
    })),
  };
}

const eq = (route: Route, column: string) =>
  new URL(route.request().url()).searchParams.get(column)?.replace('eq.', '');

async function routeFixture(page: Page, style: ShowStyle) {
  // Later routes win, so the catch-all goes first.
  await page.route('**/rest/v1/**', route => fulfillRows(route, []));
  await page.route('**/rest/v1/shows?*', route => fulfillRows(route, [showRow(style)]));
  await page.route('**/rest/v1/trials?*', route => fulfillRows(route, TRIALS));
  await page.route('**/rest/v1/classes?*', route => {
    const trialId = eq(route, 'trial_id');
    return fulfillRows(
      route,
      CLASSES.filter(row => !trialId || row.trial_id === trialId)
    );
  });
}

/** Scroll through once so reveal-on-scroll sections are drawn, then return to the top. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 500) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(50);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
}

const FONT_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

/** A fallback face would compare as a false difference, or hide a real one: fail instead. */
function watchFontRequests(page: Page): string[] {
  const failed: string[] = [];
  page.on('requestfailed', request => {
    if (FONT_HOSTS.test(request.url())) failed.push(request.url());
  });
  page.on('response', response => {
    if (FONT_HOSTS.test(response.url()) && !response.ok()) failed.push(response.url());
  });
  return failed;
}

/** Wait until the faces the style asked Google Fonts for are the ones on screen. */
async function expectStyleFontsLoaded(page: Page) {
  await page.waitForFunction(
    () => {
      const links = [
        ...document.querySelectorAll<HTMLLinkElement>('link[href*="fonts.googleapis.com/css"]'),
      ];
      const wanted = links.flatMap(link =>
        new URL(link.href).searchParams.getAll('family').map(family => family.split(':')[0])
      );
      const faces = [...document.fonts];
      return (
        wanted.length > 0 &&
        links.every(link => link.sheet) &&
        faces.every(face => face.status !== 'loading' && face.status !== 'error') &&
        faces.some(
          face => face.status === 'loaded' && wanted.includes(face.family.replaceAll('"', ''))
        )
      );
    },
    undefined,
    { timeout: 60_000 }
  );
}

test.describe('public show page, every style', () => {
  test.skip(!process.env.PUBLIC_STYLE_VISUAL, 'run with scripts/qa/public-style-visual.sh');
  test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

  for (const style of STYLES) {
    for (const [size, viewport] of Object.entries(VIEWPORTS)) {
      test(`${style} ${size}`, async ({ page }) => {
        test.setTimeout(400_000);
        await page.clock.setFixedTime(NOW);
        await page.setViewportSize(viewport);
        await routeFixture(page, style);
        const failedFonts = watchFontRequests(page);
        await page.goto(`/shows/${SHOW_ID}`, { waitUntil: 'domcontentloaded', timeout: 200_000 });
        await expect(page.getByText('Heartland Scent Work Club').first()).toBeVisible({
          timeout: 120_000,
        });
        await expect(page.locator('#offered-classes')).toBeAttached({ timeout: 30_000 });
        await settle(page);
        await expectStyleFontsLoaded(page);
        expect(failedFonts, 'every web font request must succeed').toEqual([]);
        await expect(page).toHaveScreenshot(`${style}-${size}.png`, {
          fullPage: true,
          animations: 'disabled',
          // Repeat runs of the same code differ by a few anti-aliased pixels.
          maxDiffPixels: 50,
          timeout: 30_000,
        });
      });
    }
  }
});
