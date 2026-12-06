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

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);

test.setTimeout(240_000);

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await waitForScreenText(page);
}

test('records the text the secretary screens render', async ({ page }) => {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAsSecretary(page, '/', { reuseSession: false });

  let record: RenderedTextRecord = { version: 1, screens: [] };
  const capture = async (screen: string) => {
    await settle(page);
    record = upsertScreen(record, { screen, role: ROLE, lines: await readScreenLines(page) });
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
