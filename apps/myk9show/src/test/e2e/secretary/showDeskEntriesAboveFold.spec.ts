import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';
import { keepBrowserStorage } from '../helpers/keptBrowserStorage';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';

/**
 * MYK9-1989: on a laptop, Show Desk with a class selected leaves room for the class's entries,
 * measured as the secretary meets it: the class opened and NOT scrolled. The owner, on a MacBook:
 * the headers stacked above the entries filled about three quarters of the window. From lg the
 * class header is always compact (the name, its status and the buttons on one line; the settings
 * are in Edit class, the class menu's first item: MYK9-2379, MYK9-2968), the breadcrumb row folds away, nothing sits between the tabs and the schedule (MYK9-3285), the class panel starts beside the
 * schedule heading, and a locked check-in is a lock icon, so every row is one line tall.
 *
 * The class's next step is one line above the entries (owner, 2026-12-12, MYK9-2968: the checklist
 * leads, one line where height is short, and six entry rows stay in view). Without scrolling, at
 * least six whole rows are on screen at 1280x800 and 1440x900 (none under the panel's edge or the
 * header), and the next step comes before the first row.
 * The class name stays in view while the entries scroll. Phone and tablet keep the full card.
 *
 * Read-only. Seeded target only: it needs the demo seed's Heartland show with the load fixture's
 * entries in Exterior Excellent, and Container Novice A's three scored rows. It skips unless
 * MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true (the isolated target), and the shared-staging write
 * guard stays installed as a second net.
 */

const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000033';
/**
 * Midday in Chicago on the seeded Heartland show's start date. Each reseed moves that date
 * (`CURRENT_DATE + 45` in supabase/seed-demo.sql), so it is read from the database, never pinned.
 * Read-only, and only from a Supabase on this machine. 18:00 UTC is midday in Chicago in either
 * offset, so the clock lands inside the show's first day.
 */
async function showDayClock(): Promise<Date> {
  const url = process.env.VITE_SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !key) throw new Error('Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Refusing to read the show date from a non-local Supabase.');
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await db
    .from('shows')
    .select('start_date')
    .eq('id', LIVE_SECRETARY_SHOW_ID)
    .single();
  if (error || !data?.start_date) throw new Error(`Seeded show start date: ${error?.message}`);
  return new Date(`${String(data.start_date).slice(0, 10)}T18:00:00Z`);
}

/**
 * Show Desk on the seeded show's start date (MYK9-2775). Signed in with real time first, then the
 * browser's clock moves to show day. The session is this test's own: a token refreshed under the
 * moved clock must never reach the run's shared saved session (MYK9-1056).
 */
async function openClassOnShowDay(page: Page, viewport: { width: number; height: number }) {
  await installSharedStagingWriteGuard(page);
  await keepBrowserStorage(page);
  await page.setViewportSize(viewport);
  await signInAsSecretary(page, '/', { reuseSession: false });
  // setSystemTime, not setFixedTime: the clock moves on, so the app's own timers still run.
  await page.clock.setSystemTime(await showDayClock());
  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}?focus=${CLASS_ID}`);
  await expectClassOpen(page);
}
const CLASS_NAME = 'Exterior Excellent';
// Three scored rows (Willow, Scout, Cooper) in the demo seed: their check-in is locked.
const SCORED_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000031';
const SCORED_CLASS_NAME = 'Container Novice A';

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

// A cold dev server compiles the show page on first load.
test.setTimeout(120_000);

async function openClass(
  page: Page,
  viewport: { width: number; height: number },
  classId = CLASS_ID,
  className = CLASS_NAME
) {
  await installSharedStagingWriteGuard(page);
  await keepBrowserStorage(page);
  await page.setViewportSize(viewport);
  await signInAsSecretary(page, '/');
  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}?focus=${classId}`);
  await expectClassOpen(page, className);
}

async function expectClassOpen(page: Page, className = CLASS_NAME) {
  await expect(page.getByRole('heading', { level: 2, name: className })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId('class-entry-row').first()).toBeAttached({ timeout: 60_000 });
}

/** Whole entry rows on screen: inside the window and every clipping box, and not covered. */
async function measureRows(page: Page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="class-entry-row"]')];
    const header = document.querySelector<HTMLElement>('[data-testid="focused-class-header"]');
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    const whole = rows.filter(row => {
      const box = row.getBoundingClientRect();
      if (box.top < headerBottom - 1 || box.bottom > window.innerHeight + 1) return false;
      for (let el = row.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).overflowY === 'visible') continue;
        const clip = el.getBoundingClientRect();
        if (box.top < clip.top - 1 || box.bottom > clip.bottom + 1) return false;
      }
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return !!hit && row.contains(hit);
    });
    return {
      total: rows.length,
      whole: whole.length,
      headerPosition: header ? getComputedStyle(header).position : null,
      headerCompact: header?.dataset.compact === 'true',
    };
  });
}

for (const viewport of [
  { width: 1280, height: 800, minRows: 6 },
  { width: 1440, height: 900, minRows: 6 },
]) {
  test(`${viewport.width}x${viewport.height}: ${viewport.minRows} entry rows show on load, no scrolling (MYK9-1989)`, async ({
    page,
  }) => {
    // Measured on show day, as the secretary meets it (MYK9-2775): the browser's date is the
    // seeded show's start date. The publish list left Show Desk for Needs Attention (MYK9-3285).
    await openClassOnShowDay(page, viewport);
    await expect(page.getByRole('region', { name: /^Required to publish/ })).toHaveCount(0);
    await expect(page.locator('[data-cockpit-layout]')).toHaveAttribute(
      'data-cockpit-layout',
      'split'
    );
    // No scrolling: the page is where it loaded.
    const firstRow = page.getByTestId('class-entry-row').first();
    await expect(firstRow).toBeInViewport();
    // The next step leads the entries (MYK9-2968). Polled: the list can re-render while the show
    // is still loading, and a row between renders has no box.
    await expect(async () => {
      const nextStep = await page.getByTestId('class-checklist-summary').boundingBox();
      const row = await firstRow.boundingBox();
      expect(nextStep).not.toBeNull();
      expect(row).not.toBeNull();
      expect(nextStep!.y).toBeLessThan(row!.y);
    }).toPass({ timeout: 30_000 });

    const rows = await measureRows(page);
    // Positive control: the class has far more entries than fit, so the count is the window's answer.
    expect(rows.total).toBeGreaterThan(20);
    expect(rows.whole).toBeGreaterThanOrEqual(viewport.minRows);
    expect(rows.headerCompact).toBe(true);
    expect(rows.headerPosition).toBe('sticky');
    await expect(page.getByRole('heading', { level: 2, name: CLASS_NAME })).toBeInViewport();

    // Nothing was deleted: the settings are in Edit class, the first item in the class's menu.
    await expect(page.getByRole('button', { name: 'Class settings' })).toHaveCount(0);
    await page.getByRole('button', { name: `Actions for ${CLASS_NAME}` }).click();
    await page.getByRole('menuitem', { name: 'Edit class' }).click();
    const settings = page.getByTestId('class-live-settings');
    // A session of its own starts with a cold replica: Edit class may sync the trial's classes
    // before it opens, so it gets the same cold-load allowance as the class itself.
    await expect(settings).toBeVisible({ timeout: 60_000 });
    for (const label of ['Status', 'Judge', 'Expected start']) {
      await expect(settings.getByText(label, { exact: true })).toBeVisible();
    }
    // Scoring is its own section further down the same page (MYK9-3659).
    await expect(
      page.getByTestId('class-scoring').getByText('How this class is scored', { exact: true })
    ).toBeVisible();
  });
}

// MYK9-3285: what the premium still needs is listed on Needs Attention, not on Show Desk.
test('1280x800: the premium requirements live on Needs Attention (MYK9-3285)', async ({ page }) => {
  await openClassOnShowDay(page, { width: 1280, height: 800 });
  await expect(page.getByText(/still needs:/)).toHaveCount(0);
  await expect(page.getByText(/attention across the show/i)).toHaveCount(0);
  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}/attention`);
  const groups = page.getByTestId('publish-requirements');
  // A cold replica on a fresh session: the same allowance the class itself gets.
  await expect(groups).toBeVisible({ timeout: 60_000 });
  await expect(
    groups.getByRole('heading', { name: /still needs|requirements|Required to publish/ }).first()
  ).toBeVisible();
});

// MYK9-2379: the header is one line, so opening Requirements leaves the class panel its height.
test('1280x720: with Requirements open the scroll area keeps most of the window (MYK9-2379)', async ({
  page,
}) => {
  await openClass(page, { width: 1280, height: 720 });
  const header = page.getByTestId('focused-class-header');
  const headerBox = await header.boundingBox();
  expect(headerBox, 'the header has a box').not.toBeNull();
  // One line: the name, the status badge and the buttons.
  expect(headerBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThan(80);

  const requirements = page.getByTestId('focused-class-requirements').getByRole('button').first();
  await requirements.click();
  await expect(requirements).toHaveAttribute('aria-expanded', 'true');
  await requirements.scrollIntoViewIfNeeded();

  const visible = await requirements.evaluate(el => {
    const block = document.querySelector<HTMLElement>('[data-testid="focused-class-header"]');
    // The class's own scroller (split) or the page, whichever scrolls it.
    let bottom = window.innerHeight;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) {
        bottom = Math.min(bottom, node.getBoundingClientRect().bottom);
        break;
      }
    }
    return {
      height: bottom - (block?.getBoundingClientRect().bottom ?? 0),
      window: window.innerHeight,
    };
  });
  // Below the pinned header, at least half the window is scrollable class content.
  expect(visible.height).toBeGreaterThanOrEqual(visible.window * 0.5);
});

// MYK9-2379: with the class's trial collapsed the header says the judge, counts and times too;
// that summary shrinks and truncates, and never runs under the class menu (Edit class lives in
// it since MYK9-2968).
test('1280x800: a long summary stays left of the class Actions menu (MYK9-2379)', async ({
  page,
}) => {
  await openClass(page, { width: 1280, height: 800 });
  await page
    .getByRole('button', { name: /^Collapse Trial 1/ })
    .first()
    .click();
  const summary = page.getByTestId('focused-class-summary');
  await expect(summary).toContainText('·');
  const summaryBox = await summary.boundingBox();
  const menuBox = await page
    .getByRole('button', { name: `Actions for ${CLASS_NAME}` })
    .boundingBox();
  expect(summaryBox && menuBox, 'both have boxes').toBeTruthy();
  expect((summaryBox?.x ?? 0) + (summaryBox?.width ?? 0)).toBeLessThanOrEqual(
    (menuBox?.x ?? 0) + 1
  );
});

test('1280x800: the class name stays in view while the entries scroll (MYK9-1989)', async ({
  page,
}) => {
  await openClass(page, { width: 1280, height: 800 });
  const heading = page.getByRole('heading', { level: 2, name: CLASS_NAME });
  // The list re-renders while it settles, which can detach the row mid-scroll: scroll again.
  const lastRow = page.getByTestId('class-entry-row').last();
  await expect(async () => {
    await lastRow.scrollIntoViewIfNeeded({ timeout: 2_000 });
    await expect(lastRow).toBeInViewport({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(heading).toBeInViewport();
});

test('1280x800: a locked check-in is a lock icon, so a scored row is one line tall (MYK9-1989)', async ({
  page,
}) => {
  await openClass(page, { width: 1280, height: 800 }, SCORED_CLASS_ID, SCORED_CLASS_NAME);
  const rows = page.getByTestId('class-entry-row');
  await expect(rows.first()).toBeAttached();
  // The class is finished, so its scores lead and the entries sit closed below them (MYK9-2693).
  const entries = page.getByTestId('finished-class-entries');
  await entries.getByText('Entries and run order').click();
  await expect(entries).toHaveAttribute('open', '');
  // From lg the lock icon shows and the words are sr-only, so they take no line under the control.
  await expect(rows.first().getByTestId('locked-reason-icon')).toBeVisible();
  await expect(rows.first().getByText(/status is locked/)).toHaveCSS('position', 'absolute');
  const heights = await rows.evaluateAll(list =>
    list.map(row => row.getBoundingClientRect().height)
  );
  expect(heights.length).toBeGreaterThan(0);
  for (const height of heights) expect(height).toBeLessThan(70);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test(`${viewport.width}x${viewport.height}: keeps the full class card, unpinned (MYK9-1989)`, async ({
    page,
  }) => {
    await openClass(page, viewport);
    const header = page.getByTestId('focused-class-header');
    await expect(header).toHaveCSS('position', 'static');
    await expect(header).not.toHaveAttribute('data-compact', 'true');
    // The settings are in Edit class, in the class menu, so the card has no fields (MYK9-2379).
    await expect(page.getByRole('button', { name: `Actions for ${CLASS_NAME}` })).toBeVisible();
    await expect(page.getByText('Expected start', { exact: true })).toHaveCount(0);
  });
}

// MYK9-2980: on a phone each row is a few short stacked lines, so the entries table never scrolls
// sideways and a row's check-in, run status, result and menu are reachable without swiping. The
// widths run from a small phone to a wide one, below the 42rem section width where the laptop
// table takes over.
async function expectPhoneRowsFit(page: Page, viewport: { width: number }) {
  // The table's own scroll wrapper (the section around it carries the same name).
  const area = page.getByTestId('class-entries-table').locator('xpath=..');
  await expect(area).toBeVisible();
  const width = await area.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(width.scroll).toBeLessThanOrEqual(width.client);

  // What is drawn stays in its own cell: the check-in, run status and result contents never run
  // past their cell's edge, so none can sit under its neighbor or the row menu.
  const overflows = await page.getByTestId('class-entry-row').evaluateAll(rows =>
    rows.flatMap((row, index) => {
      const cells = [...row.querySelectorAll('td')].slice(-4);
      if (cells.length < 4) return [`row ${index}: cells missing`];
      return cells.slice(0, 3).flatMap((cell, at) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const drawn = range.getBoundingClientRect();
        const box = cell.getBoundingClientRect();
        if (drawn.width === 0) return [];
        return drawn.right > box.right + 0.5 || drawn.left < box.left - 0.5
          ? [`row ${index}: ${['check-in', 'run status', 'result'][at]} runs outside its cell`]
          : [];
      });
    })
  );
  expect(overflows).toEqual([]);

  // The first row's parts all sit inside the screen, with no sideways swipe.
  const row = page.getByTestId('class-entry-row').first();
  await row.scrollIntoViewIfNeeded();
  const parts = [
    row.getByRole('button', { name: /^Change check-in for|^Check-in for/ }),
    row.getByRole('button', { name: /^Actions for/ }),
  ];
  for (const part of parts) {
    const box = await part.boundingBox();
    expect(box, 'the part has a box').not.toBeNull();
    expect((box?.x ?? -1) >= 0).toBe(true);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport.width);
  }
}

for (const viewport of [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 560, height: 900 },
]) {
  test(`${viewport.width}x${viewport.height}: the entries table does not scroll sideways (MYK9-2980)`, async ({
    page,
  }) => {
    await openClass(page, viewport);
    await expectPhoneRowsFit(page, viewport);
  });
}

// A finished class: its rows carry a result (time, faults, placement), the widest cell.
for (const viewport of [
  { width: 375, height: 812 },
  { width: 560, height: 900 },
]) {
  test(`${viewport.width}x${viewport.height}: a scored class's rows fit too (MYK9-2980)`, async ({
    page,
  }) => {
    await openClass(page, viewport, SCORED_CLASS_ID, SCORED_CLASS_NAME);
    const entries = page.getByTestId('finished-class-entries');
    await entries.getByText('Entries and run order').click();
    await expect(entries).toHaveAttribute('open', '');
    await expect(page.getByTestId('class-entry-result').first()).toBeVisible();
    await expectPhoneRowsFit(page, viewport);
  });
}
