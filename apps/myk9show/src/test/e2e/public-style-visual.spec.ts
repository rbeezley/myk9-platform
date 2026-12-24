import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
 * Every PostgREST read is answered from the fixture below, the clock is fixed, and each web font
 * is fetched once and reused, so the only thing that differs between the two runs is the code.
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
    accepts_day_of_entries: true,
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

const FONT_CACHE = process.env.PUBLIC_STYLE_FONT_CACHE ?? join(tmpdir(), 'myk9-public-style-fonts');

/**
 * Google Fonts does not answer the same URL with the same bytes every time, and a face that differs
 * by hundredths of a pixel moves whole words. So the first answer is kept and replayed.
 */
async function fromFontCache(route: Route) {
  const key = createHash('sha1').update(route.request().url()).digest('hex');
  const file = join(FONT_CACHE, key);
  if (!existsSync(`${file}.json`)) {
    const response = await route.fetch();
    // Not kept, and passed through, so `expectStyleRendered` reports the face that failed.
    if (!response.ok()) return route.fulfill({ response });
    // The body arrives decompressed, so the headers that describe the wire form no longer hold.
    const headers = response.headers();
    delete headers['content-encoding'];
    delete headers['content-length'];
    mkdirSync(FONT_CACHE, { recursive: true });
    writeFileSync(file, await response.body());
    writeFileSync(`${file}.json`, JSON.stringify(headers));
  }
  await route.fulfill({
    status: 200,
    headers: JSON.parse(readFileSync(`${file}.json`, 'utf8')) as Record<string, string>,
    body: readFileSync(file),
  });
}

const eq = (route: Route, column: string) =>
  new URL(route.request().url()).searchParams.get(column)?.replace('eq.', '');

async function routeFixture(page: Page, style: ShowStyle) {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, fromFontCache);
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

/** Faces a font stack may name that the machine supplies itself. */
const SYSTEM_FONTS = [
  'system-ui',
  '-apple-system',
  'ui-monospace',
  'ui-sans-serif',
  'ui-serif',
  'monospace',
  'sans-serif',
  'serif',
  'Georgia',
  'Times New Roman',
  'Arial Narrow',
];

/**
 * A screenshot proves nothing unless it is of the style asked for, in its own faces: a page that
 * fell back to another layout or font could match its own baseline. So the style's root must be
 * on the page, every family its text asks for first must have loaded, and nothing may have fallen
 * back: a weight or italic that failed shows as a face in `error` (or still `loading`), and a
 * stylesheet that failed has no `sheet`.
 */
async function expectStyleRendered(page: Page, style: ShowStyle) {
  // Field Guide's public page (MYK9-3370) marks itself apart from its wizard receipt.
  const suffix = style === 'fieldGuide' ? '-page' : '';
  const root = `[data-${style.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}${suffix}]`;
  await expect(page.locator(root), `the ${style} layout must render`).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(
          ([selector, system]) => {
            const asked = new Set<string>();
            for (const element of document.querySelectorAll(`${selector} *`)) {
              const hasText = [...element.childNodes].some(
                node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()
              );
              if (!hasText || !element.getClientRects().length) continue;
              const first = getComputedStyle(element).fontFamily.split(',')[0]!;
              asked.add(first.trim().replace(/^["']|["']$/g, ''));
            }
            const loaded = new Set(
              [...document.fonts]
                .filter(face => face.status === 'loaded')
                .map(face => face.family.replace(/^["']|["']$/g, ''))
            );
            const unready = [...document.fonts]
              .filter(face => face.status === 'error' || face.status === 'loading')
              .map(face => `${face.family} ${face.weight} ${face.style}: ${face.status}`);
            const failedSheets = [
              ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
            ]
              .filter(link => !link.sheet)
              .map(link => link.href);
            const missing = [...asked].filter(name => !system.includes(name) && !loaded.has(name));
            return [...missing, ...unready, ...failedSheets];
          },
          [root, SYSTEM_FONTS] as const
        ),
      { message: `every face the ${style} text asks for must load`, timeout: 60_000 }
    )
    .toEqual([]);
}

// The comparison is exact on color, so text must rasterize the same way in every run.
test.use({
  launchOptions: {
    args: ['--disable-partial-raster', '--disable-skia-runtime-opts', '--font-render-hinting=none'],
  },
});

test.describe('public show page, every style', () => {
  test.skip(!process.env.PUBLIC_STYLE_VISUAL, 'run with scripts/qa/public-style-visual.sh');
  test.use({
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });

  for (const style of STYLES) {
    for (const [size, viewport] of Object.entries(VIEWPORTS)) {
      test(`${style} ${size}`, async ({ page }) => {
        test.setTimeout(400_000);
        await page.clock.setFixedTime(NOW);
        await page.setViewportSize(viewport);
        await routeFixture(page, style);
        await page.goto(`/shows/${SHOW_ID}`, { waitUntil: 'domcontentloaded', timeout: 200_000 });
        await expect(page.getByText('Heartland Scent Work Club').first()).toBeVisible({
          timeout: 120_000,
        });
        await expect(page.locator('#offered-classes')).toBeAttached({ timeout: 30_000 });
        await settle(page);
        await expectStyleRendered(page, style);
        await expect(page).toHaveScreenshot(`${style}-${size}.png`, {
          fullPage: true,
          animations: 'disabled',
          // No allowance: a pixel of any color that changes is a change, down to a 1px divider.
          threshold: 0,
          maxDiffPixels: 0,
          timeout: 30_000,
        });
      });
    }
  }
});
