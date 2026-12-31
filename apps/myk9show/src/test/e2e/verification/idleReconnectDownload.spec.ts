import { expect, test } from '@playwright/test';
import { disposableClass, registerDisposableProofHooks } from './disposableClass';
import {
  evidence,
  expectDeviceQueueDrained,
  isolatedClient,
  replica,
  rolePage,
  row,
  setState,
} from './showDayProof.helpers';

/**
 * MYK9-2535: an idle ringside device (nothing queued) that reconnects downloads the server's newer
 * row on its own, with no event dispatched by the test. Device A is offline and holds the saved
 * row; the server row then moves on (a secretary-side change); A reconnects and must reach the
 * server's version by itself.
 *
 * Cadence relied on: the provider's back-online handler (ReplicationSyncProvider, "Back online -
 * triggering sync"), which starts a full sync pass and then the open show's scoped entries and
 * classes pass once the browser reports the network is back (MYK9-3841). The test only calls `context.setOffline(false)`, which is the browser's own `online`
 * event; it never dispatches `online` or `visibilitychange`, which would start the pass itself.
 * The wait is that handler's immediate start, a 60 s margin for the pass to finish and, as the
 * outer bound, the 60 s offline fallback poll (the poll is not what this proves).
 *
 * Runs only in the isolated show-day proof (playwright.show-day.config.ts).
 */

const RECONNECT_PASS_MS = 60_000;

async function storedVersion(page: Parameters<typeof replica>[0], entryId: string) {
  const { row: stored } = await replica(page, entryId);
  return (stored as { serverVersion?: number } | null)?.serverVersion ?? null;
}

// The stored record's `data` is the mapped entity (camelCase `runOrder`; the proof run showed no
// `run_order` key), unlike the snake_case `result_status` that also appears there.
async function storedRunOrder(page: Parameters<typeof replica>[0], entryId: string) {
  const { row: stored } = await replica(page, entryId);
  return (stored?.data as { runOrder?: number } | undefined)?.runOrder ?? null;
}

test.describe('idle device reconnect download', () => {
  test.beforeAll(({ browserName }, info) => {
    test.skip(
      info.project.name !== 'isolated-show-day-proof',
      `Use the dedicated manual proof config (this run: ${browserName}, ${info.project.name})`
    );
  });
  registerDisposableProofHooks();

  test('a reconnecting device with an empty queue downloads the newer server row by itself (MYK9-2535)', async ({
    browser,
  }, info) => {
    test.setTimeout(10 * 60_000);
    const client = isolatedClient();
    const f = await disposableClass(client, 1);
    const [entryId] = f.ids as [string];
    const device = await rolePage(
      browser,
      'JUDGE',
      `/at-show/${f.showId}/class/${f.classId}/score/${entryId}`
    );
    try {
      await expect(device.page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
      const before = await row(client, entryId);
      await expect.poll(() => storedVersion(device.page, entryId)).toBe(before.version);

      // Offline, with nothing queued.
      await device.context.setOffline(true);
      await expect.poll(() => device.page.evaluate(() => navigator.onLine)).toBe(false);
      await expectDeviceQueueDrained(device.page);

      // The server moves on while this device is away.
      const newRunOrder = (before.run_order ?? 0) + 7;
      const moved = await setState(client, entryId, { run_order: newRunOrder });
      expect(moved.version).toBeGreaterThan(before.version);
      // Precondition: the device's offline copy is genuinely behind the server.
      expect(await storedVersion(device.page, entryId)).toBeLessThan(moved.version);
      expect(await storedRunOrder(device.page, entryId)).toBe(before.run_order);
      await evidence(info, 'offline-copy-behind', {
        deviceVersion: await storedVersion(device.page, entryId),
        serverVersion: moved.version,
      });

      // Reconnect with the browser's own online event only; no dispatched events afterward.
      await device.context.setOffline(false);
      await expect
        .poll(() => storedVersion(device.page, entryId), { timeout: RECONNECT_PASS_MS })
        .toBe(moved.version);
      expect(await storedRunOrder(device.page, entryId)).toBe(newRunOrder);
      // It had nothing to send, so the newer row came from a download, not an upload reply.
      await expectDeviceQueueDrained(device.page);
      expect(device.nonLocalSocketUrls).toEqual([]);
      await evidence(info, 'downloaded', { entryId, version: moved.version });
    } finally {
      await device.context.setOffline(false).catch(() => undefined);
      await device.context.close().catch(() => undefined);
    }
  });
});
