import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsExhibitor, signInAsSecretary, signInAsTestUser } from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import {
  EXHIBITOR_PAGES,
  pageOpened,
  type WalkedPage,
} from '../../e2e-helpers/guideExhibitorPages';
import { PALETTE_TASKS, opensExpectedPanel } from '../../e2e-helpers/guidePaletteTasks';
import {
  readScreenLines,
  upsertScreen,
  waitForScreenText,
  type RenderedTextRecord,
} from '../../e2e-helpers/renderedText';

/**
 * MYK9-2415 (part a): walk the secretary's screens on the seeded show and write the text they
 * render to a JSON record, which the guide check will read in place of the app's source code.
 *
 * Read-only: it signs in, opens pages and tabs, and clicks nothing that writes. It runs only on
 * the isolated target (MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true) and writes the record only when
 * GUIDE_TEXT_OUT names a file, so the nightly suite never touches the repository.
 */

let record: RenderedTextRecord = { version: 1, screens: [] };
const SHOW_PAGES = ['entries', 'reports', 'results', 'register'] as const;

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(480_000);
test.describe.configure({ mode: 'serial' });

function recorder(page: Page, role: string) {
  return async (screen: string, scope?: string): Promise<string[]> => {
    await settle(page);
    const lines = await readScreenLines(page, scope);
    record = upsertScreen(record, { screen, role, lines });
    return lines;
  };
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await waitForScreenText(page);
}

test('records the text the secretary screens render', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsSecretary(page, '/', { reuseSession: false });

  const capture = recorder(page, 'secretary');

  await page.goto('/secretary');
  await capture('secretary-home');

  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}`);
  await capture('show-page');

  // By position: a tab's badge count can change between clicks, and the names with it.
  const tabs = page.getByRole('tab');
  const count = await tabs.count();
  for (let index = 0; index < count; index += 1) {
    const tab = tabs.nth(index);
    const name = ((await tab.innerText()) ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\s*\d+$/, '')
      .trim();
    await tab.click();
    await capture(`show-tab: ${name || index}`);
  }

  // The show's own pages, each reached by address, so a label on any of them can be confirmed.
  for (const page_ of SHOW_PAGES) {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}/${page_}`);
    await capture(`show-page: ${page_}`);
  }

  // The palette itself, then each task it lists.
  const openPalette = async () => {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}`);
    await settle(page);
    await page
      .getByRole('button', { name: /actions and search/i })
      .first()
      .click();
    await page.getByPlaceholder(/search dogs, people, shows, clubs/i).waitFor();
  };
  await openPalette();
  await capture('palette', '[role="dialog"]');
  const skipped: string[] = [];
  for (const { task, expects } of PALETTE_TASKS) {
    try {
      await openPalette();
      await page
        .getByRole('dialog')
        .getByText(task, { exact: true })
        .first()
        .click({ timeout: 5_000 });
      const lines = await capture(`palette: ${task}`, '[role="dialog"]');
      const before = record.screens.find(r => r.screen === 'show-page')?.lines ?? [];
      if (!opensExpectedPanel(lines, expects, before)) {
        skipped.push(`${task} (opened, but ${expects} is not on screen)`);
      }
    } catch {
      skipped.push(`${task} (did not open)`);
    }
  }
  // A task that is renamed, gone, will not open or opens the wrong thing fails the walk, so a record with a hole in it is
  // never written over a complete one.
  if (skipped.length > 0) {
    throw new Error(`Palette tasks not recorded: ${skipped.join(', ')}`);
  }

  test.info().annotations.push({
    type: 'screens',
    description: record.screens.map(s => `${s.screen} (${s.lines.length})`).join(', '),
  });
  if (record.screens.length < 3) throw new Error(`Only ${record.screens.length} screens recorded`);
});

test('records the text the exhibitor screens render', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsExhibitor(page, '/', { reuseSession: false });
  const capture = recorder(page, 'exhibitor');
  const missed: string[] = [];
  for (const exhibitorPage of EXHIBITOR_PAGES) {
    try {
      await page.goto(exhibitorPage.path);
      const lines = await capture(`exhibitor: ${exhibitorPage.path}`);
      const finalPath = new URL(page.url()).pathname;
      if (!pageOpened(exhibitorPage, finalPath, lines)) {
        missed.push(`${exhibitorPage.path} (ended on ${finalPath}, or its text is missing)`);
      }
    } catch {
      missed.push(`${exhibitorPage.path} (did not open)`);
    }
  }
  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}/register`);
  const registerLines = await capture('exhibitor: show register');
  if (!registerLines.some(line => /step 1 of 4/i.test(line))) missed.push('show register');
  if (missed.length > 0) throw new Error(`Exhibitor pages not recorded: ${missed.join(', ')}`);
});

const HEARTLAND_CLUB = '/clubs/dededede-0000-0000-0000-000000000001';

test('records the text the club admin screens render', async ({ page }) => {
  // The club-admin account exists only where E2E_CLUB_ADMIN_PASSWORD is set (MYK9-137); the nightly
  // suite does not pass it, so there this walk is skipped. Writing the record (GUIDE_TEXT_OUT) needs it.
  test.skip(!process.env.E2E_CLUB_ADMIN_PASSWORD, 'Needs E2E_CLUB_ADMIN_PASSWORD');
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsTestUser(page, 'CLUB_ADMIN');
  const capture = recorder(page, 'club-admin');
  const missed: string[] = [];
  const check = (walked: WalkedPage, lines: string[]) => {
    const finalPath = new URL(page.url()).pathname;
    if (!pageOpened(walked, finalPath, lines))
      missed.push(`${walked.path} (ended on ${finalPath})`);
  };
  const clubPage: WalkedPage = { path: HEARTLAND_CLUB, expects: /^Heartland Scent Work Club$/i };

  // Members and Payments redirect to the club page's own tabs, so the page is recorded once, by tab.
  await page.goto('/club-admin/members');
  await page.getByRole('tablist').first().waitFor();
  const tabs = page.getByRole('tab');
  const count = await tabs.count();
  for (let index = 0; index < count; index += 1) {
    const tab = tabs.nth(index);
    const name = ((await tab.innerText()) ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\s*\d+$/, '')
      .trim();
    await tab.click();
    const lines = await capture(`club page tab: ${name || index}`);
    check(clubPage, lines);
    if ((await tab.getAttribute('aria-selected')) !== 'true')
      missed.push(`tab ${name} did not open`);
  }

  // The club's own actions: Edit club (three tabs) and Add show for this club.
  const openPalette = async () => {
    await page.goto(HEARTLAND_CLUB);
    await page.getByRole('tablist').first().waitFor();
    await settle(page);
    await page
      .getByRole('button', { name: /actions and search/i })
      .first()
      .click();
    await page.getByPlaceholder(/search dogs, people, shows, clubs/i).waitFor();
  };
  await openPalette();
  await capture('club palette', '[role="dialog"]');
  await page.getByRole('dialog').getByText('Edit club', { exact: true }).first().click();
  const editTabs = page.getByRole('dialog').getByRole('tab');
  await editTabs.first().waitFor();
  for (let index = 0; index < (await editTabs.count()); index += 1) {
    const tab = editTabs.nth(index);
    const name = ((await tab.innerText()) ?? '').trim();
    await tab.click();
    const lines = await capture(`club palette: Edit club, ${name}`, '[role="dialog"]');
    if (!lines.some(line => /^Editing profile for /i.test(line))) missed.push(`Edit club, ${name}`);
  }
  await openPalette();
  await page
    .getByRole('dialog')
    .getByText('Add show for this club', { exact: true })
    .first()
    .click();
  const addShow = await capture('club palette: Add show for this club');
  if (!addShow.some(line => /step 1/i.test(line))) missed.push('Add show for this club');
  if (missed.length > 0) throw new Error(`Club admin pages not recorded: ${missed.join(', ')}`);
});

test('writes the record', () => {
  const out = process.env.GUIDE_TEXT_OUT;
  if (!out) return;
  // Written only when every walk filled the record: run on its own, this test finds nothing and fails.
  const has = (role: string, screen: string) =>
    record.screens.some(s => s.role === role && s.screen === screen);
  const missing = [
    ...['secretary-home', 'show-page'].filter(screen => !has('secretary', screen)),
    ...[...EXHIBITOR_PAGES.map(p => p.path), 'show register']
      .map(path => `exhibitor: ${path}`)
      .filter(screen => !has('exhibitor', screen)),
    ...[
      'club page tab: Upcoming Shows',
      'club page tab: Members',
      'club page tab: Payments',
      'club palette: Edit club, Basic Info',
      'club palette: Add show for this club',
    ].filter(screen => !has('club-admin', screen)),
    ...PALETTE_TASKS.map(t => `palette: ${t.task}`).filter(screen => !has('secretary', screen)),
  ];
  if (missing.length > 0)
    throw new Error(`Record is incomplete, not written: ${missing.join(', ')}`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), `${JSON.stringify(record, null, 2)}\n`);
});
