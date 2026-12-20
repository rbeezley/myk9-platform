import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';

/**
 * MYK9-2829: a class that has not started asks "N dogs aren't checked in" at the top of its Show
 * Desk panel. The secretary ticks two dogs, checks them in (the card count drops by two and the
 * result line says "2 dogs checked in."), then presses Undo and the same two dogs are waiting
 * again. The walk leaves the class as it found it, at laptop and phone widths.
 *
 * Stateful, seeded target only: it needs the demo seed's Heartland show with the load fixture's
 * entries in Exterior Excellent (upcoming, nobody checked in). It skips unless
 * MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true (the isolated target), and the shared-staging write
 * guard stays installed as a second net.
 */
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000033';
const CLASS_NAME = 'Exterior Excellent';

test.skip(
  process.env.MYK9_PLAYWRIGHT_REGRESSION_ENABLED !== 'true',
  'Needs the seeded Heartland show (isolated target only)'
);
test.setTimeout(300_000);

/** Midday in Chicago on the seeded show's start date, read from the local database only. */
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

/** Entries of the class the server holds as checked in, read with the local service role. */
async function serverCheckedInCount(): Promise<number> {
  const url = process.env.VITE_SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Refusing to read check-in state from a non-local Supabase.');
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { count, error } = await db
    .from('entries')
    .select('id', { count: 'exact', head: true })
    .eq('class_id', CLASS_ID)
    .eq('check_in_status', 'checked-in');
  if (error || count === null) throw new Error(`Server check-in count: ${error?.message}`);
  return count;
}

/**
 * The show-day clock is set after sign-in, so the real session token (issued on the real clock)
 * reads as expired and the app refreshed it before every request: about 11 refreshes a second in
 * CI, which slowed each local write and made this spec time out at a different step on different
 * runs (MYK9-3273). Each refresh answer now carries an expiry an hour after the show-day clock,
 * as it would on a device whose clock was right. The server still checks the real token.
 */
async function keepSessionFreshOnShowDayClock(page: Page, showDay: Date) {
  await page.route(/\/auth\/v1\/token\?grant_type=refresh_token/, async route => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    const expiresIn = 3600;
    await route.fulfill({
      response,
      json: {
        ...body,
        expires_in: expiresIn,
        expires_at: Math.floor(showDay.getTime() / 1000) + expiresIn,
      },
    });
  });
}

async function openClass(page: Page, viewport: { width: number; height: number }) {
  await installSharedStagingWriteGuard(page);
  await page.setViewportSize(viewport);
  await signInAsSecretary(page, '/', { reuseSession: false });
  const showDay = await showDayClock();
  await keepSessionFreshOnShowDayClock(page, showDay);
  await page.clock.setSystemTime(showDay);
  await page.goto(`/shows/${LIVE_SECRETARY_SHOW_ID}?focus=${CLASS_ID}`);
  await expect(page.getByRole('heading', { level: 2, name: CLASS_NAME })).toBeVisible({
    timeout: 60_000,
  });
  // The check-in write goes through the device's offline copy, so wait until it is saved.
  await expect(
    page.getByRole('status').filter({ hasText: /offline ready|offline copy: saved/i })
  ).toBeVisible({ timeout: 180_000 });
  // The question waits behind the class header's "N not checked in" button (MYK9-2968).
  await page.getByRole('button', { name: /^\d+ not checked in$/ }).click({ timeout: 60_000 });
}

async function waitingCount(page: Page): Promise<number> {
  const heading = page
    .getByTestId('class-check-in-choice')
    .getByText(/^\d+ dogs? (?:isn't|aren't) checked in$/);
  await expect(heading).toBeVisible({ timeout: 60_000 });
  const match = /^(\d+) dogs? (?:isn't|aren't) checked in$/.exec(
    (await heading.innerText()).trim()
  );
  if (!match) throw new Error('The card heading did not say how many dogs are waiting.');
  return Number(match[1]);
}

for (const viewport of [
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`check in two dogs from the class card, then Undo (${viewport.name})`, async ({ page }) => {
    const diag: string[] = [];
    page.on('response', async response => {
      if (!response.url().includes('ringside_update_entry')) return;
      const body = await response.text().catch(() => '');
      diag.push(
        `${new Date().toISOString()} ${response.status()} req=${response.request().postData()} res=${body.slice(0, 200)}`
      );
    });
    let refreshes = 0;
    page.on('request', request => {
      if (request.url().includes('grant_type=refresh_token')) refreshes += 1;
    });
    page.on('console', message => {
      const text = message.text();
      if (/mutation|occ|conflict|upload|dead|backoff/i.test(text)) diag.push(`console ${text.slice(0, 300)}`);
    });
    await openClass(page, viewport);
    const before = await waitingCount(page);
    const serverBefore = await serverCheckedInCount();
    expect(before).toBeGreaterThan(2);

    const card = page.getByTestId('class-check-in-choice');
    await card.getByRole('button', { name: "Pick who's here" }).click();
    const pick = page.getByTestId('class-check-in-pick');
    const boxes = pick.getByRole('checkbox');
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await pick.getByRole('button', { name: 'Check in 2 dogs' }).click();

    const result = page.getByTestId('class-check-in-result');
    await expect(result).toContainText('2 dogs checked in.', { timeout: 30_000 });
    await expect.poll(() => waitingCount(page), { timeout: 20_000 }).toBe(before - 2);
    // The write uploads in the background; the server must hold both dogs before Undo.
    await expect.poll(serverCheckedInCount, { timeout: 30_000 }).toBe(serverBefore + 2);

    await result.getByRole('button', { name: 'Undo' }).click();
    // As long as the other waits here: the show-day clock is set after sign-in, so the session
    // token reads as expired and the page refreshes it about every 200ms, which slows every
    // local write (MYK9-2968: 25 refreshes in 5s pinned, none on the real clock).
    await expect(page.getByTestId('class-check-in-result')).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(() => waitingCount(page), { timeout: 20_000 }).toBe(before);
    // Cleanup is only done when the server is back where it started, not just this device.
    console.log(`DIAGCOUNT ${viewport.name} token refreshes: ${refreshes}`);
    try {
      await expect.poll(serverCheckedInCount, { timeout: 30_000 }).toBe(serverBefore);
    } catch (error) {
      const stores = await page.evaluate(async () => {
        const out: string[] = [];
        const dbs = await indexedDB.databases();
        for (const info of dbs) {
          if (!info.name) continue;
          const db: IDBDatabase = await new Promise((resolve, reject) => {
            const req = indexedDB.open(info.name!);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          for (const name of ['pending_mutations', 'failed_mutations']) {
            if (!db.objectStoreNames.contains(name)) continue;
            const rows: unknown[] = await new Promise(resolve => {
              const req = db.transaction(name).objectStore(name).getAll();
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => resolve([]);
            });
            out.push(`${info.name}/${name}: ${JSON.stringify(rows).slice(0, 3000)}`);
          }
          db.close();
        }
        return out;
      });
      throw new Error(`DIAG ${String(error)}\n${stores.join('\n')}\n${diag.slice(-40).join('\n')}`);
    }
  });
}
