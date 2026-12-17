import { test, expect, type Page } from '@playwright/test';
import { startChunkFaultServer, type ChunkFaultServer } from './helpers/chunkFaultServer';

/**
 * MYK9-3134: with no internet, a full reload on the paper scoresheet and the secretary late-entry
 * page opens the app from the device's copy, through the real service worker, instead of the
 * browser's own "no internet" page. Hermetic: no sign-in and no database. A signed-out boot lands on
 * the app's own sign-in screen, which is itself proof the shell (not a browser error) was served.
 *
 * Offline is simulated by closing the origin server, so every request the worker makes fails the way
 * it does at a venue with no connection. A page the allow-list leaves off must still fail to load.
 */

const COVERED = [
  '/scoring/classes/dec1a55e-0000-0000-0000-000000000032/entries',
  '/scoring/classes/dec1a55e-0000-0000-0000-000000000032/entries/e1',
  '/secretary/register/dededede-0000-0000-0000-000000000010',
];
const LEFT_OFF = '/secretary/messages';

let server: ChunkFaultServer;
let origin: string;

test.beforeAll(async () => {
  server = await startChunkFaultServer();
  origin = server.origin;
});

test.afterAll(async () => {
  await server.close().catch(() => undefined);
});

async function controlledPage(page: Page): Promise<void> {
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test('offline reload on scoresheet and late-entry pages opens the app; others still fail', async ({
  page,
}) => {
  await controlledPage(page);
  await server.close();

  const hasShell = () =>
    page.evaluate(() => !!document.querySelector('meta[name="myk9-supabase-origin"]'));

  for (const path of COVERED) {
    // A signed-out boot may be sent on to /sign-in once the app has started; that is the app running,
    // not the browser's error page. The reload under test is the covered address itself, so each
    // pass requests it again (twice) instead of reloading wherever a redirect ended up.
    for (let pass = 0; pass < 2; pass += 1) {
      await page.goto(`${origin}${path}`, { waitUntil: 'load' });
      await expect.poll(hasShell).toBe(true);
      // The app's own screen, never the loading skeleton: this hermetic build has no backend, so
      // the boot ends on its sign-in screen or its "could not finish loading" notice.
      await expect(
        page
          .getByRole('button', { name: /sign in/i })
          .first()
          .or(page.getByRole('heading', { name: 'myK9Show could not finish loading' }))
      ).toBeVisible();
    }
  }

  await expect(page.goto(`${origin}${LEFT_OFF}`, { waitUntil: 'load' })).rejects.toThrow();
});
