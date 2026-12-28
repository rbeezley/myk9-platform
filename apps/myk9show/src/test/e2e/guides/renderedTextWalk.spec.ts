import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import {
  signInAsExhibitor,
  signInAsJudge,
  signInAsSecretary,
  signInAsTestUser,
} from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
import {
  prepareFullClass,
  restoreFullClass,
  waitlistAdmin,
} from '../secretary/waitlistJourneyFixture';
import { signedInPage } from '../secretary/waitlistJourneySteps';
import {
  markShowCompleted,
  walkClosedShowScreens,
  walkCloseoutScreens,
  walkWaitlistScreens,
} from './guideWaitlistWalk';
import {
  EXHIBITOR_PAGES,
  pageOpened,
  type WalkedPage,
} from '../../e2e-helpers/guideExhibitorPages';
import { EXPECTED_SCREENS } from '../../e2e-helpers/guideRecordScreens';
import { SCREEN_WALKS } from '../../e2e-helpers/guideScreenWalks';
import { walkJudgeCheckIn } from '../../e2e-helpers/guideJudgeCheckIn';
import { JUDGE_RESULTS, JUDGE_SCREENS } from '../../e2e-helpers/guideJudgePages';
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
// A fresh session per test, and no first-download screen in front of the pages being read.
const WALK_SIGN_IN = { reuseSession: false, skipFirstDownload: true };
const SHOW_PAGES = ['entries', 'reports', 'results', 'register'] as const;

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(480_000);
test.describe.configure({ mode: 'serial' });

function recorder(page: Page, role: string) {
  // `settleFirst: false` reads at once, for a transient element (a toast) that settling would outlast.
  return async (screen: string, scope?: string, settleFirst = true): Promise<string[]> => {
    if (settleFirst) await settle(page);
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
  await signInAsSecretary(page, '/', WALK_SIGN_IN);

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
      .getByRole('button', { name: /(actions|show tools) and search/i })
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
      // Some rows are listed only once typed (MYK9-3660), so type the name for every task.
      await page.getByPlaceholder(/search dogs, people, shows, clubs/i).fill(task);
      await page
        .getByRole('dialog')
        .getByText(task, { exact: true })
        .first()
        .click({ timeout: 5_000 });
      // A task that opens a panel leaves a dialog open, so only that dialog is read. One that goes to
      // a page closes the palette and leaves none, so the page is read: the choice is made here,
      // in the open, not by a capture that quietly falls back to the page behind a missing dialog.
      await settle(page);
      const panelOpen = (await page.locator('[role="dialog"]').count()) > 0;
      const lines = await capture(`palette: ${task}`, panelOpen ? '[role="dialog"]' : undefined);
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

  // Email delivery's scheduled-email settings sit in a slide-out since MYK9-2863.
  await openPalette();
  await page.getByPlaceholder(/search dogs, people, shows, clubs/i).fill('Email delivery status');
  await page
    .getByRole('dialog')
    .getByText('Email delivery status', { exact: true })
    .first()
    .click();
  await settle(page);
  await page
    .getByRole('button', { name: /scheduled email settings/i })
    .first()
    .click();
  await page.getByRole('dialog').first().waitFor();
  const scheduled = await capture(
    'palette: Email delivery, Scheduled email settings',
    '[role="dialog"]'
  );
  if (!scheduled.some(line => /^Accepted entries$/i.test(line))) {
    throw new Error('Scheduled email settings did not open with its lifecycle emails');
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
  await signInAsExhibitor(page, '/', WALK_SIGN_IN);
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
  // The dog page's actions sit in the top bar's Actions menu; the guide quotes its Edit dog.
  await page.goto('/dogs');
  await page.waitForURL(/\/dogs\/[^/]+$/);
  await settle(page);
  await page
    .getByRole('button', { name: /actions and search/i })
    .first()
    .click();
  await page.getByRole('dialog').first().waitFor();
  const dogActions = await capture('exhibitor: dog page Actions', '[role="dialog"]');
  if (!dogActions.some(line => /^Edit dog$/.test(line))) missed.push('dog page Actions');
  await page.keyboard.press('Escape');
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
      .getByRole('button', { name: /(actions|show tools) and search/i })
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

test('records the text the secretary report, label and show desk screens render', async ({
  page,
}) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsSecretary(page, '/', WALK_SIGN_IN);
  const capture = recorder(page, 'secretary');
  const missed: string[] = [];

  // Each report is chosen from its card on Reports. The printable ones render in a frame.
  const reportCard = (name: string) =>
    page.getByTestId('report-card').filter({ hasText: name }).first();
  const openReport = async (name: string) => {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}/reports`);
    await settle(page);
    await reportCard(name).getByRole('button').first().click();
    await settle(page);
  };
  for (const name of ['Show Catalog', 'Financial Report']) {
    try {
      await openReport(name);
      const frame = page.frameLocator('iframe[title="Report Preview"]');
      await frame.getByRole('heading', { level: 1 }).waitFor({ timeout: 15_000 });
      const handle = await page.locator('iframe[title="Report Preview"]').elementHandle();
      const inner = await handle?.contentFrame();
      if (!inner) throw new Error('no frame');
      await page.waitForTimeout(1_500);
      const lines = await readScreenLines(inner);
      record = upsertScreen(record, { screen: `report: ${name}`, role: 'secretary', lines });
      await capture(`report page: ${name}`);
    } catch {
      missed.push(name);
    }
  }
  try {
    await openReport('Armband Labels');
    await page
      .getByText('Printer Calibration')
      .first()
      .click({ timeout: 5_000 })
      .catch(() => undefined);
    await capture('report page: Armband Labels');
  } catch {
    missed.push('Armband Labels');
  }

  // The picker's collapsed More reports group, opened, so the reports the guide names there are read.
  try {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}/reports`);
    await settle(page);
    await page.getByRole('button', { name: /^More reports/ }).click();
    const lines = await capture('report picker: More reports');
    if (!lines.includes('Judge Supply Checklists')) missed.push('More reports did not open');
  } catch {
    missed.push('More reports');
  }

  // Edit show, each section but Premium. Premium builds its text on open and can record a failure
  // (Codex rounds 1 and 2 on PR 5020), so it is left out; the guide's Premium quotes stay on the unreachable list.
  try {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}`);
    await settle(page);
    await page
      .getByRole('button', { name: /(actions|show tools) and search/i })
      .first()
      .click();
    await page.getByPlaceholder(/search dogs, people, shows, clubs/i).waitFor();
    await page.getByRole('dialog').getByText('Edit show', { exact: true }).first().click();
    const sections = page
      .getByRole('dialog')
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button');
    await sections.first().waitFor();
    for (let index = 0; index < (await sections.count()); index += 1) {
      const link = sections.nth(index);
      const name = ((await link.innerText()) ?? '').trim();
      if (name === 'Premium') continue;
      await link.click();
      if (name === 'Entry limits') {
        // Class limits are folded by trial; the guide quotes what is inside one.
        await page
          .getByRole('dialog')
          .getByRole('button', { name: /^Trial 1 / })
          .click();
      }
      const lines = await capture(
        `edit show: ${name}`,
        `[role="dialog"] section[aria-label="${name}"]`
      );
      if (lines.some(line => /loading|couldn't/i.test(line))) missed.push(`edit show: ${name}`);
      if (name === 'Fees' && !lines.includes('Armband Settings'))
        missed.push('edit show: Fees is not the fees section');
    }
  } catch {
    missed.push('Edit show sections');
  }

  // Show Desk, one class focused: the per-dog menu and the check-in picker (opened, never saved).
  try {
    await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}`);
    await settle(page);
    const focusLink = page.locator('a[href*="focus="]').first();
    if (await focusLink.count()) {
      await focusLink.click();
    } else {
      await page
        .getByRole('button', { name: /^(Buried|Interior) (Novice|Advanced)$/ })
        .first()
        .click();
    }
    const rowMenu = page.getByRole('button', { name: /^Actions for #/ }).first();
    await rowMenu.waitFor({ timeout: 20_000 });
    await settle(page);
    await capture('show desk: one class');
    await rowMenu.click();
    await page.getByRole('menu').waitFor();
    const menuLines = await capture('show desk: dog menu', '[role="menu"]');
    if (!menuLines.includes('Change handler')) throw new Error('dog menu is not the dog row menu');
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: /^Change check-in for / })
      .first()
      .click();
    await page.getByRole('dialog').waitFor();
    await capture('show desk: check-in picker', '[role="dialog"]');
    await page.keyboard.press('Escape');
  } catch (error) {
    missed.push(`Show Desk one class: ${String(error).slice(0, 300)}`);
  }

  if (missed.length > 0)
    throw new Error(`Report and show screens not recorded: ${missed.join(', ')}`);
});

// Each walk opens screens of one kind, reads them and closes them; one test apiece, so one failing
// walk names itself. They share the module's record, and the last test writes it.

for (const { name, role, signIn, walk } of SCREEN_WALKS) {
  test(`records the text the ${name} screens render`, async ({ page }) => {
    await installSharedStagingWriteGuard(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    if (signIn === 'secretary') await signInAsSecretary(page, '/', WALK_SIGN_IN);
    if (signIn === 'club-admin') {
      test.skip(!process.env.E2E_CLUB_ADMIN_PASSWORD, 'Needs E2E_CLUB_ADMIN_PASSWORD');
      await signInAsTestUser(page, 'CLUB_ADMIN');
    }
    if (signIn === 'exhibitor') await signInAsExhibitor(page, '/', WALK_SIGN_IN);
    const missed = await walk(page, LIVE_SECRETARY_SHOW_ID, recorder(page, role));
    if (missed.length > 0) throw new Error(`${name} screens not recorded: ${missed.join(', ')}`);
  });
}

test('records the text the judge screens render', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  // The judge scores on a phone, so this walk reads the phone layout.
  await page.setViewportSize({ width: 430, height: 900 });
  await signInAsJudge(page, '/', WALK_SIGN_IN);
  const capture = recorder(page, 'judge');
  const missed: string[] = [];
  const seen = async (name: string, recordAs = name): Promise<string[]> => {
    const walked = JUDGE_SCREENS.find(s => s.screen === name);
    if (!walked) throw new Error(`No judge screen named ${name}`);
    const lines = await capture(recordAs);
    const finalPath = new URL(page.url()).pathname;
    if (!pageOpened(walked, finalPath, lines)) missed.push(`${recordAs} (ended on ${finalPath})`);
    return lines;
  };

  await page.goto('/judge/dashboard');
  await seen('judge: dashboard');
  await page.goto('/at-show');
  await seen('judge: Ringside, pick a show');
  await page.getByText('Club demo show').first().click();
  await seen('judge: show class list');
  await page.getByText('Interior Advanced').first().click();
  const pendingTab = await seen('judge: class entries, Pending');
  await page
    .getByText(/^Completed/)
    .first()
    .click();
  const completedTab = await seen('judge: class entries, Completed');
  // The tab labels show on both tabs, so a click that changed nothing would record the same screen twice.
  if (JSON.stringify(pendingTab) === JSON.stringify(completedTab)) {
    missed.push('judge: class entries, Completed (the tab did not change the list)');
  }
  await page
    .getByText(/^Pending/)
    .first()
    .click();

  missed.push(...(await walkJudgeCheckIn(page, capture)));

  // The scoresheet, up to Score Confirmation. Nothing is confirmed, so nothing is saved.
  await page.getByText('Bear', { exact: true }).first().click();
  await seen('judge: scoresheet');
  await page
    .getByRole('button', { name: /^start$/i })
    .first()
    .click();
  await page.waitForTimeout(1_000);
  await page
    .getByRole('button', { name: /^stop$/i })
    .first()
    .click();
  // Each result opens its own section (Non-Qualifying Reason, Excused Reason, ...), and no other
  // result shows another's. Absent and Qualified have none, so they must show none of them.
  const resultHeading: Record<string, RegExp | undefined> = {
    NQ: /^Non-Qualifying Reason$/i,
    Excused: /^Excused Reason$/i,
    DQ: /^Disqualification Reason/i,
  };
  const allHeadings = Object.values(resultHeading) as RegExp[];
  for (const result of JUDGE_RESULTS) {
    await page
      .getByRole('button', { name: new RegExp(`^${result}$`) })
      .first()
      .click();
    const lines = await seen('judge: scoresheet', `judge: scoresheet, ${result}`);
    const own = resultHeading[result];
    const wrong = allHeadings.some(h => lines.some(l => h.test(l)) !== (h === own));
    if (wrong) missed.push(`judge: scoresheet, ${result} (showed the wrong result section)`);
  }
  await page
    .getByRole('button', { name: /^Qualified$/ })
    .first()
    .click();
  const beforeSave = await capture('judge: scoresheet, Qualified, before Save');
  await page
    .getByRole('button', { name: /^save$/i })
    .first()
    .click();
  const confirmation = await capture('judge: Score Confirmation');
  const shows = (lines: string[]) => lines.some(line => /^Confirm & Submit$/i.test(line));
  if (!shows(confirmation) || shows(beforeSave)) missed.push('Score Confirmation');

  // Signed in, the sign-in page offers the passcode route.
  await page.goto('/sign-in');
  await seen('judge: sign-in page, signed in');
  await page
    .getByText(/join a show with a passcode/i)
    .first()
    .click();
  await seen('judge: join a show with a passcode');
  if (missed.length > 0) throw new Error(`Judge screens not recorded: ${missed.join(', ')}`);
});

// MYK9-2928: the screens that need a changed database. The waitlist walk joins and offers through
// the screens on the seeded full class; the closed-show walk marks the seeded show completed.
// Both undo their changes, and neither pays, declines, closes or reopens anything.
test('records the text the exhibitor waitlist screens render', async ({ browser }) => {
  test.setTimeout(420_000);
  const admin: SupabaseClient = waitlistAdmin();
  const since = new Date().toISOString();
  const snapshot = await prepareFullClass(admin);
  try {
    const exhibitor = await signedInPage(browser, signInAsExhibitor, '/');
    const missed = await walkWaitlistScreens(
      browser,
      admin,
      exhibitor,
      recorder(exhibitor, 'exhibitor')
    );
    await exhibitor.context().close();
    if (missed.length > 0) throw new Error(`Waitlist screens not recorded: ${missed.join(', ')}`);
  } finally {
    await restoreFullClass(admin, snapshot, since);
  }
});

test('records the text the secretary closeout screens render', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsSecretary(page, '/', WALK_SIGN_IN);
  const missed = await walkCloseoutScreens(page, recorder(page, 'secretary'));
  const admin = waitlistAdmin();
  const undo = await markShowCompleted(admin);
  try {
    missed.push(...(await walkClosedShowScreens(browser, p => recorder(p, 'secretary'))));
  } finally {
    await undo();
  }
  if (missed.length > 0) throw new Error(`Closeout screens not recorded: ${missed.join(', ')}`);
});

test('writes the record', () => {
  const out = process.env.GUIDE_TEXT_OUT;
  if (!out) return;
  // Written only when every walk filled the record: run on its own, this test finds nothing and fails.
  const has = (role: string, screen: string) =>
    record.screens.some(s => s.role === role && s.screen === screen);
  const missing = EXPECTED_SCREENS.filter(e => !has(e.role, e.screen)).map(
    e => `${e.role}: ${e.screen}`
  );
  if (missing.length > 0)
    throw new Error(`Record is incomplete, not written: ${missing.join(', ')}`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), `${JSON.stringify(record, null, 2)}\n`);
});
