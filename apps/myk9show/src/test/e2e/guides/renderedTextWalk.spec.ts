import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';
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

const ROLE = 'secretary';

/**
 * The tasks in the Actions and search palette (Ctrl K) a secretary opens from the show page. Each
 * is opened and closed again, never submitted. A task that opens a page instead of a panel is
 * recorded all the same; the walk returns to the show page before the next one.
 */
const PALETTE_TASKS = [
  'Edit show',
  'Add entry',
  'Add trial',
  'Add classes',
  'Select classes',
  'Check-in desk',
  'Self check-in',
  'Access codes',
  'Message exhibitors',
  'Email delivery',
  'Lunch orders',
  'Judge supplies',
  'Tasks and notes',
  'Incident log',
  'Add show',
  'Add dog',
  'Add person',
  'Add club',
];

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(480_000);

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await waitForScreenText(page);
}

test('records the text the secretary screens render', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsSecretary(page, '/', { reuseSession: false });

  let record: RenderedTextRecord = { version: 1, screens: [] };
  const capture = async (screen: string, scope?: string) => {
    await settle(page);
    record = upsertScreen(record, {
      screen,
      role: ROLE,
      lines: await readScreenLines(page, scope),
    });
  };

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
  for (const task of PALETTE_TASKS) {
    try {
      await openPalette();
      await page
        .getByRole('dialog')
        .getByText(task, { exact: true })
        .first()
        .click({ timeout: 5_000 });
      await capture(`palette: ${task}`, '[role="dialog"]');
    } catch {
      skipped.push(task);
    }
  }
  // A task that is renamed, gone or will not open fails the walk, so a record with a hole in it is
  // never written over a complete one.
  if (skipped.length > 0) {
    throw new Error(`Palette tasks not recorded: ${skipped.join(', ')}`);
  }

  const out = process.env.GUIDE_TEXT_OUT;
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), `${JSON.stringify(record, null, 2)}\n`);
  }
  test.info().annotations.push({
    type: 'screens',
    description: record.screens.map(s => `${s.screen} (${s.lines.length})`).join(', '),
  });
  if (record.screens.length < 3) throw new Error(`Only ${record.screens.length} screens recorded`);
});
