import { test, expect } from '@playwright/test';
import { findChunk, startChunkFaultServer } from './helpers/chunkFaultServer';

/**
 * MYK9-3852: on a device's very first visit, a signal lost before any reload must not stop a screen
 * the app has not opened yet. The worker downloads the app, but the page that installed it has no
 * worker answering for it unless the worker claims it, so the screen's lazy chunk went to the network
 * and failed with the file already on the device. Hermetic: no sign-in, no database, no reload.
 *
 * Offline is simulated by closing the origin server. /fees stands in for the scoresheet: a lazy
 * route, public, and never loaded before the signal is cut.
 */
test('a first visit opens a new screen offline without a reload', async ({ page }) => {
  findChunk('FeesPage'); // fails loudly if the route stops being its own chunk
  const server = await startChunkFaultServer();
  try {
    await page.goto(`${server.origin}/`, { waitUntil: 'load' });
    let documentLoads = 0;
    page.on('load', () => {
      documentLoads += 1;
    });
    // `ready` means the download finished; the claim follows at once, with no reload.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await server.close();
    await page.evaluate(() => {
      window.history.pushState({}, '', '/fees');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await expect(page.getByRole('heading', { name: 'How our fees work' })).toBeVisible();
    expect(documentLoads).toBe(0);
  } finally {
    await server.close();
  }
});
