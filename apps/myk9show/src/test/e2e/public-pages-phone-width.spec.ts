import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';
import { fulfillRows } from './helpers/postgrestRoute';

/**
 * MYK9-2726: signed out at 390x844, Find Shows (`/shows`) measured scrollWidth 455 because the
 * Export CSV button and the four view buttons shared one row that did not wrap, and the public
 * show page measured 548 with its Entry details values cut off. Only rendered geometry sees both.
 *
 * Read-only, no sign-in: the public show page is opened for any published show with a class, and
 * every `shows` REST response for it is rewritten in flight to report each style in turn, for this
 * browser context only (same technique as banner-sticky-cta.spec.ts). No database write.
 */
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? '';
const PHONE = { width: 390, height: 844 } as const;
const SMALL_PHONE = { width: 320, height: 568 } as const;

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

/**
 * What proves a style really rendered, and where its Entry details live. A page that fell back to
 * another style has no such root, and a missing root or section fails the test instead of letting
 * another layout stand in.
 */
const STYLE_PAGE: Record<ShowStyle, { root: string; section: string }> = {
  monogram: { root: '[data-monogram]', section: '[data-monogram] .mg-particulars' },
  headline: { root: '[data-headline]', section: '[data-headline] #particulars' },
  heritage: { root: '[data-heritage]', section: '[data-heritage] #particulars' },
  banner: { root: '[data-banner]', section: '[data-banner] #particulars' },
  gazette: { root: '[data-gazette]', section: '[data-gazette] #particulars' },
  magazine: { root: '[data-magazine]', section: '[data-magazine] #particulars' },
  poster: { root: '[data-poster]', section: '[data-poster] #particulars' },
  fieldGuide: { root: '[data-field-guide-page]', section: '[data-field-guide-page] #entry-info' },
};

test.use({ viewport: PHONE });

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

function fixtureShow(index: number) {
  return {
    id: `a2a2a2a2-0000-0000-0000-00000000000${index + 1}`,
    name: `Phone Width Fixture Trial ${index + 1}`,
    organization: 'UKC',
    status: 'published',
    online_entries_enabled: true,
    entry_open_date: isoDay(-1),
    entry_close_date: isoDay(60),
    start_date: isoDay(70 + index),
    end_date: isoDay(71 + index),
    location: 'Omaha, NE',
    latitude: 41.2565,
    longitude: -95.9345,
    club_id: 'b2b2b2b2-0000-0000-0000-000000000001',
    deleted_at: null,
    club: { name: 'Phone Width Fixture Club', address: null, email: null },
    trials: [],
  };
}

/**
 * Hermetic: the signed-out shows read is answered from fixture shows, because the real guest read
 * hides every show of an `is_demo` club, which is all the isolated seed holds. Every other
 * PostgREST read gets an empty answer, so nothing reaches a real backend.
 */
async function routeFixtureShows(page: Page) {
  await page.route('**/rest/v1/**', route => fulfillRows(route, []));
  await page.route('**/rest/v1/shows?*', route => {
    if (route.request().method() === 'GET' && route.request().url().includes('clubs')) {
      return fulfillRows(route, [0, 1, 2].map(fixtureShow));
    }
    return fulfillRows(route, []);
  });
}

test('Find Shows has no horizontal scroll and the view menu is on screen at 390px (MYK9-2726)', async ({
  page,
}) => {
  test.setTimeout(200_000);
  await routeFixtureShows(page);
  await page.goto('/shows', { waitUntil: 'domcontentloaded', timeout: 200_000 });
  // On a phone the four view buttons are one "View as" menu (MYK9-2989), so the positive control
  // is that menu's trigger, and its options are checked once it is open.
  const viewMenu = page.getByTestId('view-menu');
  await expect(viewMenu).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);

  const box = await viewMenu.boundingBox();
  expect(box, 'view menu must render').not.toBeNull();
  expect(box!.x, 'view menu starts inside the viewport').toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, 'view menu ends inside the viewport').toBeLessThanOrEqual(
    PHONE.width
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    'document scrollWidth must fit the 390px viewport'
  ).toBeLessThanOrEqual(PHONE.width);
  await expectNoHorizontalOverflow(page, 'Find Shows');

  await viewMenu.click();
  for (const name of ['Cards', 'Table', 'Calendar', 'Map']) {
    const item = page.getByRole('menuitemradio', { name });
    await expect(item).toBeVisible();
    const itemBox = await item.boundingBox();
    expect(itemBox, `${name} option must render`).not.toBeNull();
    expect(itemBox!.x, `${name} option starts inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(
      itemBox!.x + itemBox!.width,
      `${name} option ends inside the viewport`
    ).toBeLessThanOrEqual(PHONE.width);
  }

  // The guest-only Export CSV button joins the result line in the table view on a phone.
  await page.getByRole('menuitemradio', { name: 'Table' }).click();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expectNoHorizontalOverflow(page, 'Find Shows (table view)');
});

/**
 * MYK9-3548: a signed-out visitor has no app shell to clear the fixed header, so the Find Shows
 * heading sat 20px under it, with or without the install banner.
 */
test('the signed-out Find Shows heading starts below the top bar at 390px (MYK9-3548)', async ({
  page,
}) => {
  test.setTimeout(200_000);
  await routeFixtureShows(page);
  await page.goto('/shows', { waitUntil: 'domcontentloaded', timeout: 200_000 });
  const heading = page.getByRole('heading', { level: 1, name: 'Find Shows' });
  await expect(heading).toBeVisible({ timeout: 60_000 });
  const headingGapBelowBar = () =>
    heading.evaluate(h => {
      // The app header is the page's first fixed `nav`.
      const bar = [...document.querySelectorAll('nav')].find(
        n => getComputedStyle(n).position === 'fixed'
      );
      return bar ? h.getBoundingClientRect().top - bar.getBoundingClientRect().bottom : null;
    });
  // Polled: the page and the banner both slide in.
  await expect.poll(headingGapBelowBar, { timeout: 30_000 }).toBeGreaterThanOrEqual(0);

  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt'), {
        prompt: async () => {},
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      })
    );
  });
  await expect(page.getByRole('button', { name: 'Dismiss install banner' })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect.poll(headingGapBelowBar, { timeout: 30_000 }).toBeGreaterThanOrEqual(0);
});

/**
 * MYK9-3581: the same for the stop-alerts link from a follow email, at phone and computer widths.
 * The page changes nothing until the button is pressed, so this reads and writes nothing.
 */
for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
]) {
  test(`the signed-out stop-alerts heading starts below the top bar at ${viewport.width}px (MYK9-3581)`, async ({
    page,
  }) => {
    test.setTimeout(200_000);
    await page.setViewportSize(viewport);
    await page.route('**/rest/v1/**', route => fulfillRows(route, []));
    await page.goto('/unfollow?t=00000000-0000-4000-8000-000000003581', {
      waitUntil: 'domcontentloaded',
      timeout: 200_000,
    });
    const heading = page.getByRole('heading', { level: 1, name: 'Stop these alerts?' });
    await expect(heading).toBeVisible({ timeout: 60_000 });
    // Polled: the page slides in.
    await expect
      .poll(
        () =>
          heading.evaluate(h => {
            // The app header is the page's first fixed `nav`.
            const bar = [...document.querySelectorAll('nav')].find(
              n => getComputedStyle(n).position === 'fixed'
            );
            return bar ? h.getBoundingClientRect().top - bar.getBoundingClientRect().bottom : null;
          }),
        { timeout: 30_000 }
      )
      .toBeGreaterThanOrEqual(0);
  });
}

/**
 * MYK9-3509 / MYK9-3600: the "Back from the payment page" notice a payment-link payer lands on
 * rendered above the public landing's own clearance for the fixed signed-out header, so the bar
 * hid it at every width. Signed out, the notice makes no payment lookup, so this reads only the
 * published show the other public-page checks read.
 */
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  for (const outcome of ['success', 'cancelled'] as const) {
    test(`the signed-out payment-link notice (${outcome}) starts below the top bar at ${viewport.width}px (MYK9-3600)`, async ({
      page,
    }) => {
      test.setTimeout(200_000);
      test.skip(
        !SUPABASE_URL || !SUPABASE_ANON_KEY,
        'Needs VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (apps/myk9show/.env).'
      );
      await page.setViewportSize(viewport);
      const showId = await pickPublishedShowId();
      await page.goto(
        `/shows/${showId}?payment=${outcome}&session_id=cs_test_myk9_3600_${outcome}`,
        { waitUntil: 'domcontentloaded', timeout: 200_000 }
      );
      const notice = page.getByTestId('payment-link-return-notice');
      await expect(notice).toContainText('Back from the payment page', { timeout: 200_000 });
      // Measure once the page has finished sliding in, and only a notice that is really painted.
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter(a => a.effect?.getComputedTiming().endTime !== Infinity)
            .map(a => a.finished.catch(() => undefined))
        )
      );
      await expect
        .poll(
          () =>
            notice.evaluate(el => {
              const box = el.getBoundingClientRect();
              const painted =
                el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
                box.width > 1 &&
                box.height > 1;
              // The app header is the page's first fixed `nav`.
              const bar = [...document.querySelectorAll('nav')].find(
                n => getComputedStyle(n).position === 'fixed'
              );
              if (!painted || !bar) return null;
              return box.top - bar.getBoundingClientRect().bottom;
            }),
          { timeout: 30_000 }
        )
        .toBeGreaterThanOrEqual(0);
    });
  }
}

/**
 * MYK9-3623: the Magazine cover's phone set piece (drawing, day numbers, month and town in one
 * row) pushed the page sideways when the days had two digits. The real-show walks below only meet
 * those dates by chance, so this one answers every read from a fixture with wide ones. Two-month
 * dates share the row, so they are checked for printing over the town too.
 */
const COVER_DATES = {
  'two-digit days': ['2027-09-28', '2027-09-29'],
  'two months': ['2027-09-30', '2027-10-01'],
} as const;

for (const [label, [first, last]] of Object.entries(COVER_DATES)) {
  // 280px is where two-month dates were once printed over the town.
  for (const width of [PHONE.width, SMALL_PHONE.width, 280]) {
    test(`Magazine cover fits ${width}px with ${label} and a long town (MYK9-3623)`, async ({
      page,
    }) => {
      test.setTimeout(200_000);
      await page.setViewportSize({ width, height: 800 });
      const trials = [first, last].map((date, index) => ({
        id: `c3623c36-0000-0000-0000-00000000000${index}`,
        date,
        timezone: 'America/Chicago',
        deleted_at: null,
      }));
      const show = {
        ...fixtureShow(0),
        style: 'magazine',
        landing_style: 'magazine',
        start_date: first,
        end_date: last,
        city: 'Murfreesboro',
        state: 'TN',
        trials,
      };
      await page.route('**/rest/v1/**', route => fulfillRows(route, []));
      await page.route('**/rest/v1/shows?*', route => fulfillRows(route, [show]));
      await page.route('**/rest/v1/trials?*', route => fulfillRows(route, trials));
      await page.goto(`/shows/${show.id}`, { waitUntil: 'domcontentloaded', timeout: 200_000 });
      // Positive control: the set piece itself is what is measured.
      const days = page.locator('[data-magazine] .mz-typeart__days');
      const month = page.locator('[data-magazine] .mz-typeart__month');
      await expect(month).toContainText('Murfreesboro', { timeout: 200_000 });
      // Measure in the real display face, which is wider than the fallback it swaps from.
      await page.waitForFunction(
        () => [...document.fonts].some(f => f.family.includes('Fraunces') && f.status === 'loaded'),
        undefined,
        { timeout: 30_000 }
      );
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalOverflow(page, 'Magazine cover');
      for (const part of [days, month]) {
        const spill = await part.evaluate(el => el.scrollWidth - el.clientWidth);
        expect(spill, 'no cover text runs out of its box onto its neighbor').toBeLessThanOrEqual(1);
      }
    });
  }
}

async function pickPublishedShowId(): Promise<string> {
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await anon
    .from('shows')
    .select('id, trials!inner(id, classes!inner(id))')
    .eq('status', 'published')
    .is('deleted_at', null)
    .limit(1);
  expect(error, 'reading a published show with classes must not error').toBeNull();
  expect(data?.length, 'needs one published show with a class to pick from').toBeGreaterThan(0);
  return data![0].id as string;
}

async function openShowAsStyle(
  page: Page,
  showId: string,
  style: (typeof STYLES)[number],
  name?: string
) {
  await page.route('**/rest/v1/shows*', async route => {
    const response = await route.fetch();
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      await route.fulfill({ response });
      return;
    }
    const force = (row: unknown) => {
      if (!row || typeof row !== 'object' || (row as { id?: unknown }).id !== showId) return;
      const r = row as Record<string, unknown>;
      if (name) r.name = name;
      r.style = style;
      r.landing_style = style;
      r.experience_is_published = false;
      r.experience_published_style = null;
    };
    if (Array.isArray(body)) body.forEach(force);
    else force(body);
    await route.fulfill({ response, json: body });
  });
  await page.goto(`/shows/${showId}`, { waitUntil: 'domcontentloaded', timeout: 200_000 });
}

/** Value cells of the Entry details / particulars list: `td`s, `dd`s and Monogram's value spans, with text. */
async function clippedEntryDetailValues(page: Page, style: ShowStyle) {
  return page.evaluate(spec => {
    const vw = document.documentElement.clientWidth;
    const root = document.querySelector(spec.root);
    const section = !root ? null : document.querySelector(spec.section);
    const values = [
      ...(section?.querySelectorAll<HTMLElement>('td, dd, .mg-particulars__row > :last-child') ??
        []),
    ].filter(el => (el.textContent ?? '').trim() && el.getBoundingClientRect().width > 0);
    const clipped: string[] = [];
    for (const el of values) {
      const r = el.getBoundingClientRect();
      const label = `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
      if (r.left < -0.5 || r.right > vw + 0.5) clipped.push(`${label} outside viewport`);
      if (el.scrollWidth > el.clientWidth + 1) clipped.push(`${label} cut off inside itself`);
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX === 'visible') continue;
        const ar = a.getBoundingClientRect();
        if (r.right > ar.right + 0.5 || r.left < ar.left - 0.5) {
          clipped.push(`${label} clipped by ${a.tagName}`);
          break;
        }
      }
    }
    return { count: values.length, clipped };
  }, STYLE_PAGE[style]);
}

/** MYK9-2744: the Poster closing heading was a fixed 168px inside an overflow-hidden section. */
async function expectPosterClosingHeadingFits(page: Page) {
  const heading = page.locator('[data-poster] [data-poster-final-cta] h2');
  await expect(heading, 'the Poster closing heading must render').toHaveCount(1);
  await heading.scrollIntoViewIfNeeded();
  const fit = await heading.evaluate(h => {
    const section = h.closest('[data-poster-final-cta]')!;
    // A range over the heading's contents includes words that spill out of its box.
    const range = document.createRange();
    range.selectNodeContents(h);
    return {
      scrollWidth: h.scrollWidth,
      clientWidth: h.clientWidth,
      textRight: range.getBoundingClientRect().right,
      sectionRight: section.getBoundingClientRect().right,
    };
  });
  expect(fit.scrollWidth, 'heading text fits its own box').toBeLessThanOrEqual(fit.clientWidth);
  expect(fit.textRight, 'heading text ends inside its section').toBeLessThanOrEqual(
    fit.sectionRight
  );
}

/**
 * MYK9-2987: the Monogram h1 was a fixed 88px, so an eight-character word measured 377px in a
 * 327px column and lost its right edge while page width and Entry details still passed. A range
 * over the heading's contents includes letters that spill out of its box.
 */
async function expectHeroTitleFits(page: Page, firstWord: string) {
  const title = page.locator('[data-monogram] h1.mg-hero__title');
  await expect(title, 'the Monogram hero title must render').toHaveCount(1);
  // Measure in the real display face, not the fallback serif it swaps from.
  // The face must be registered AND loaded: `document.fonts.check` is true while no
  // @font-face exists yet, and the stylesheet link is injected after first render.
  await page.waitForFunction(
    () =>
      [...document.fonts].some(
        f => f.family.replaceAll('"', '') === 'Bodoni Moda' && f.status === 'loaded'
      ),
    undefined,
    { timeout: 30_000 }
  );
  await page.waitForTimeout(500);
  const fit = await title.evaluate((h, word) => {
    const hero = h.closest('.mg-hero')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(h);
    const text = range.getBoundingClientRect();
    const box = h.getBoundingClientRect();
    // The first word is measured on its own: it must stay on one line, not split mid-word.
    const node = h.firstChild as Text;
    const wordRange = document.createRange();
    wordRange.setStart(node, 0);
    wordRange.setEnd(node, word.length);
    return {
      fontSize: parseFloat(getComputedStyle(h).fontSize),
      scrollWidth: h.scrollWidth,
      clientWidth: h.clientWidth,
      textLeft: text.left,
      textRight: text.right,
      boxLeft: box.left,
      boxRight: box.right,
      heroLeft: hero.left,
      heroRight: hero.right,
      wordLines: new Set([...wordRange.getClientRects()].map(r => Math.round(r.top))).size,
    };
  }, firstWord);
  expect(fit.fontSize, 'title scales below the 88px desktop size on a phone').toBeLessThan(88);
  expect(fit.scrollWidth, 'title text fits its own box').toBeLessThanOrEqual(fit.clientWidth);
  expect(fit.textLeft, 'title starts inside its box').toBeGreaterThanOrEqual(fit.boxLeft - 0.5);
  expect(fit.textRight, 'title ends inside its box').toBeLessThanOrEqual(fit.boxRight + 0.5);
  expect(fit.textLeft, 'title starts inside the clipping hero').toBeGreaterThanOrEqual(
    fit.heroLeft - 0.5
  );
  expect(fit.textRight, 'title ends inside the clipping hero').toBeLessThanOrEqual(
    fit.heroRight + 0.5
  );
  if (firstWord && !firstWord.startsWith('Supercali')) {
    expect(fit.wordLines, `"${firstWord}" stays on one line`).toBe(1);
  }
}

for (const title of ["Hunter's Ridge Trial", 'Supercalifragilisticexpialidocious Scent Work']) {
  test(`Monogram hero title "${title}" is fully visible at 390px (MYK9-2987)`, async ({ page }) => {
    test.setTimeout(150_000);
    test.skip(
      !SUPABASE_URL || !SUPABASE_ANON_KEY,
      'Needs VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (apps/myk9show/.env).'
    );
    await openShowAsStyle(page, await pickPublishedShowId(), 'monogram', title);
    await expect(page.locator('[data-monogram] h1.mg-hero__title')).toContainText(title, {
      timeout: 200_000,
    });
    await expectHeroTitleFits(page, title.split(' ')[0]);
    await expectNoHorizontalOverflow(page, 'monogram hero title');
  });
}

/**
 * MYK9-3288: the particulars rows that print the opening moment as "Dec 5, 2026 at 8:00 AM". The
 * time must name the show's zone and stay on one line, so a narrow phone never splits "11:59 PM".
 */
const ZONED_OPEN_ROW: Partial<Record<ShowStyle, string>> = {
  monogram: '.mg-particulars__row',
  banner: 'tr',
  poster: 'tr',
  magazine: '.mz-particulars__row',
  heritage: 'dl > div',
};

async function expectEntryTimesNameZone(page: Page, style: ShowStyle) {
  const rowSelector = ZONED_OPEN_ROW[style];
  if (!rowSelector) return;
  const rows = await page.evaluate(
    ({ spec, rowSelector }) => {
      const root = document.querySelector(spec.root);
      const section = !root ? null : document.querySelector(spec.section);
      return [...(section?.querySelectorAll<HTMLElement>(rowSelector) ?? [])]
        .filter(row => /^\s*(entries open|opens)/i.test(row.firstElementChild?.textContent ?? ''))
        .map(row => {
          const clock = [...row.querySelectorAll<HTMLElement>('span')].find(span =>
            /^\d{1,2}:\d{2} [AP]M/.test(span.textContent ?? '')
          );
          return {
            text: (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
            clockLines: clock
              ? new Set([...clock.getClientRects()].map(r => Math.round(r.top))).size
              : 0,
          };
        });
    },
    { spec: STYLE_PAGE[style], rowSelector }
  );
  expect(rows.length, `${style}: the opening row renders`).toBe(1);
  expect(rows[0].text, `${style}: the opening time names its zone`).toMatch(
    /\d{1,2}:\d{2} [AP]M [A-Z][A-Za-z0-9+:-]{1,8}$/
  );
  expect(rows[0].clockLines, `${style}: the opening time stays on one line`).toBe(1);
}

// MYK9-3288 adds 320px: Monogram's fixed 200px label column measured 381px wide there.
for (const viewport of [PHONE, SMALL_PHONE]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    for (const style of STYLES) {
      test(`public show page in ${style} style fits ${viewport.width}px with readable Entry details (MYK9-2726, MYK9-3288)`, async ({
        page,
      }) => {
        test.setTimeout(150_000);
        test.skip(
          !SUPABASE_URL || !SUPABASE_ANON_KEY,
          'Needs VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (apps/myk9show/.env).'
        );
        await openShowAsStyle(page, await pickPublishedShowId(), style);
        // Positive control: this style's own root rendered, and its Entry details section has values.
        await expect(page.locator(STYLE_PAGE[style].root).first()).toBeAttached({
          timeout: 200_000,
        });
        await expect
          .poll(async () => (await clippedEntryDetailValues(page, style)).count, {
            timeout: 200_000,
          })
          .toBeGreaterThan(0);
        // Some styles slide their sections in; measure once the page has settled, not mid-animation.
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth
              ),
            { timeout: 15_000 }
          )
          .toBeLessThanOrEqual(1)
          .catch(() => undefined);

        const { clipped } = await clippedEntryDetailValues(page, style);
        expect(clipped, 'every Entry details value is fully readable').toEqual([]);
        await expectEntryTimesNameZone(page, style);
        if (style === 'poster') await expectPosterClosingHeadingFits(page);
        if (style === 'monogram') await expectHeroTitleFits(page, '');
        await expectNoHorizontalOverflow(page, `${style} show page`);
      });
    }
  });
}
