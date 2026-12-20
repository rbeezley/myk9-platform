import { test, expect } from '@playwright/test';
import { signInAsSecretary } from './helpers/testUsers';
import { expectOfflineReady, goOffline, reportOffline } from './helpers/offlineBackend';

/**
 * MYK9-3172 (verifier gap from MYK9-3138): with no internet, the Armband Labels report opened on a
 * cold reload must finish loading from the device's copy, not stay on "Loading entry data...". The
 * component suite mocks the data hooks, so only a real browser reload proves the offline read path.
 *
 * Offline is simulated by aborting requests to Supabase (the app shell still loads, the venue
 * scenario) and reporting `navigator.onLine === false` across the reload.
 */

test.describe.configure({ timeout: 150_000 });

const SHOW_ID = 'dededede-0000-0000-0000-000000000010'; // Heartland Scent Work Classic
const AT_SHOW_URL = `/at-show/${SHOW_ID}`;
const REPORT_URL = `/shows/${SHOW_ID}/reports?report=armband-labels`;

test('Armband Labels finishes loading from the device copy with no internet', async ({
  page,
  context,
}) => {
  // 1. Prime the device online: session, role cache and the replicated show.
  await signInAsSecretary(page, AT_SHOW_URL);
  await page.waitForURL(`**${AT_SHOW_URL}`, { timeout: 30_000 });
  const primeButton = page.getByRole('button', { name: /save for show day/i });
  await expectOfflineReady(page, 75_000, primeButton);

  // 2. Backend gone, then a genuine cold load of the report.
  const interceptedCount = await goOffline(context);
  await reportOffline(context);
  await page.goto(REPORT_URL, { waitUntil: 'domcontentloaded' });

  // 3. It leaves the loading state and says where the labels came from.
  await expect(
    page.getByText('No internet. These labels come from this device', { exact: false })
  ).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText('Loading entry data...')).toHaveCount(0);
  await expect(page.getByText(/No internet, and this device has no saved copy/)).toHaveCount(0);

  // Real labels from the seeded show's numbered entries, not an empty sheet.
  await expect(page.getByTestId('label-preview-page').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('label-preview-cell').first()).toBeVisible();
  await expect(page.getByText('No entries with armbands assigned for this show')).toHaveCount(0);
  await expect(page.getByText(/\d+ labels? on \d+ pages?/)).toBeVisible();

  // Proof the backend really was cut: a route matching nothing would leave this online.
  await expect(page.evaluate(() => navigator.onLine)).resolves.toBe(false);
  expect(interceptedCount()).toBeGreaterThan(0);
});
