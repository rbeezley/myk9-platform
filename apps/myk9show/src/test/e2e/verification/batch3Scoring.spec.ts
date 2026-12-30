import { expect, test, type Locator, type TestInfo } from '@playwright/test';
import { disposableClass as scenario, registerDisposableProofHooks } from './disposableClass';
import {
  evidence,
  isolatedClient,
  judgeRow,
  queueSnapshot,
  replica,
  rolePage,
  row,
  screenshot,
  setState,
  settledValue,
} from './showDayProof.helpers';

/** The table can re-render between the assertions and the shot, detaching the element. */
async function attachElement(info: TestInfo, name: string, element: Locator) {
  let body: Buffer | undefined;
  await expect(async () => {
    body = await element.screenshot({ timeout: 5_000 });
  }).toPass({ timeout: 15_000 });
  await info.attach(name, { body, contentType: 'image/png' });
}

registerDisposableProofHooks();

// MYK9-2111: a stale-token ringside_update_entry write stays queued after the server already
// holds its values (the OCC rejection advances only the row's token). It is rebased by the next
// download pass that carries the row. That pass is forced below instead of waited for (the poll
// is 3-5 min while a show channel is subscribed), so the drain after it is short.
const FORCED_PASS_DRAIN_TIMEOUT_MS = 60_000;

test('paper scoring persists one-entry and multi-entry results after reload (MYK9-1246)', async ({
  browser,
}, info) => {
  test.setTimeout(10 * 60_000);
  const client = isolatedClient();
  for (const cardinality of [1, 2] as const) {
    const f = await scenario(client, cardinality);
    const secretary = await rolePage(
      browser,
      'SECRETARY',
      `/scoring/classes/${f.classId}/entries?mode=split`
    );
    const page = secretary.page;
    await expect(page.getByRole('heading', { name: 'Container Novice A' })).toBeVisible();
    await page.getByRole('button', { name: /Willow/ }).click();
    await page.locator('button[aria-label="Q"]').filter({ hasText: 'Qualified' }).click();
    await page.getByLabel('Search Time', { exact: true }).fill('10203');
    await page.getByRole('button', { name: '+', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(
        async () => {
          const stored = await row(client, f.willowId);
          return [
            stored.is_scored,
            stored.result_status,
            stored.search_time_seconds,
            stored.total_faults,
          ];
        },
        { timeout: 60_000 }
      )
      .toEqual([true, 'qualified', 62.03, 1]);
    await page.reload();
    const willow = page.getByRole('button', { name: /Willow/ });
    await expect(willow.getByText('Q', { exact: true })).toBeVisible();
    await expect(willow).toContainText('1:02.03');
    await expect(willow).toContainText('1 fault');
    if ((await willow.getAttribute('data-active')) !== 'true') await willow.click();
    await expect
      .poll(async () =>
        (await page.getByLabel('Search Time', { exact: true }).inputValue()).replace(/\D/g, '')
      )
      .toBe('10203');
    await screenshot(page, info, `paper-${cardinality}-after-reload`);
    // MYK9-2111: the server holds the score (read back above), but the queued write is cleared
    // only by a download pass that carries the row. Entries download per show, and the provider
    // runs a show's scoped pass only for a show a surface has mounted (showScopeTargets.ts
    // registerMountedShow, called by useShowLiveSync under ShowPresenceProvider, which the scoring
    // page does not mount; Show Desk does). The pass rides the visibility trigger
    // (useSyncPassScheduler.ts handleVisibilityChange -> scheduler.requestUntargeted, spaced
    // >= 15 s). So open Show Desk, then nudge that trigger on every poll until the queue is empty.
    await page.goto(`/shows/${f.showId}?focus=${f.classId}`);
    // MYK9-2111: this drain is intermittent. When it times out, attach the server row and the
    // device's own queue so the leftover mutation is named; the original error is rethrown.
    // The queue may drain between the last poll and the catch, so the last non-empty sample is
    // kept too.
    let lastPending: unknown[] = [];
    try {
      await expect
        .poll(
          async () => {
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            const { pending } = await replica(page, f.willowId);
            if (pending.length > 0) lastPending = pending;
            return pending.length;
          },
          { timeout: FORCED_PASS_DRAIN_TIMEOUT_MS, intervals: [1_000, 2_000, 5_000] }
        )
        .toBe(0);
    } catch (error) {
      const [server, device, local] = await Promise.allSettled([
        row(client, f.willowId),
        queueSnapshot(page),
        replica(page, f.willowId),
      ]);
      await evidence(info, `paper-${cardinality}-entry-pending-failure`, {
        server: settledValue(server),
        device: settledValue(device),
        replica: settledValue(local),
        lastPending,
      }).catch(() => undefined);
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\nlastPending: ${JSON.stringify(lastPending)}`
      );
    }
    // A write the server refused also leaves the pending queue (MutationUploadRunner moves it to
    // failed_mutations), so an empty queue alone is not proof the replay succeeded.
    const settled = await queueSnapshot(page);
    // The read itself must succeed: a missing store or an IndexedDB error is not "no failures".
    expect(Array.isArray(settled.failed_mutations)).toBe(true);
    expect(settled.failed_mutations).toEqual([]);
    expect(secretary.nonLocalSocketUrls).toEqual([]);
    await evidence(info, `paper-${cardinality}-entry`, {
      ...f,
      cardinality,
      sql: await row(client, f.willowId),
      replica: await replica(page, f.willowId),
    });
    await secretary.context.close();
  }
});

test('manual class placements agree on Show Desk, in Fix and in the report preview (MYK9-1230/MYK9-1234)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  for (const [element, count] of [
    ['Container', 2],
    ['Vehicle', 4],
  ] as const) {
    const f = await scenario(client, count, element);
    const { error } = await client
      .from('classes')
      .update({ status: 'completed', status_source: 'manual' })
      .eq('id', f.classId);
    if (error) throw error;
    for (const [index, id] of f.ids.entries())
      await setState(client, id, {
        is_scored: true,
        result_status: index === 2 ? 'nq' : index === 3 ? 'absent' : 'qualified',
        search_time_seconds: index === 0 ? 40 : index === 1 ? 30 : 0,
        total_faults: 0,
        check_in_status: 'completed',
      });
    const { data: stored, error: storedError } = await client
      .from('entries')
      .select('id,armband,final_placement,result_status')
      .eq('class_id', f.classId)
      .is('deleted_at', null)
      .order('armband');
    if (storedError) throw storedError;
    // Acceptance pins: only qualified dogs rank; NQ/ABS follow by armband.
    expect(stored?.map(entry => entry.final_placement)).toEqual(
      count === 2 ? [2, 1] : [2, 1, null, null]
    );
    const secretary = await rolePage(browser, 'SECRETARY', `/shows/${f.showId}?focus=${f.classId}`);
    const page = secretary.page;
    // MYK9-2693: the class's scores are on Show Desk now, in the focused class's own region.
    const scores = page.getByRole('region', { name: /scores$/ });
    const table = scores.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(count + 1);
    for (let index = 0; index < count; index++) {
      const entryRow = table
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: String(200 + index), exact: true }) });
      await expect(entryRow.getByRole('cell').first()).toHaveText(
        index === 0 ? '2' : index === 1 ? '1' : '—'
      );
    }
    await attachElement(info, `check-scores-${f.classId}`, table);
    await scores.getByRole('link', { name: 'Fix score for Willow', exact: true }).click();
    await expect(page.getByRole('button', { name: /Willow/ })).toContainText('2nd');
    await expect(page.getByRole('button', { name: /Cooper/ })).toContainText('1st');
    const unplaced =
      count === 4
        ? ([
            ['Ranger', 'NQ'],
            ['Juni', 'ABS'],
          ] as const)
        : [];
    for (const [dog, result] of unplaced) {
      const entryRow = page.getByRole('button', { name: new RegExp(dog) });
      await expect(entryRow).toBeVisible();
      await expect(entryRow).toContainText(result);
      await expect(entryRow).not.toContainText(/\b\d+(st|nd|rd|th)\b/);
    }
    await screenshot(page, info, `fix-${f.classId}`);
    await page.goto(
      `/shows/${f.showId}/reports?report=results-sheet&trialId=${f.trialId}&classId=${f.classId}`
    );
    const reportTable = page
      .frameLocator('iframe[title="Report Preview"]')
      .locator('table.report-table');
    await expect(reportTable).toBeVisible();
    const reportRows = reportTable.locator('tbody tr');
    await expect(reportRows).toHaveCount(count);
    const order = await reportRows.evaluateAll(rows =>
      rows.map(r => r.querySelectorAll('td')[1]?.textContent?.trim())
    );
    expect(order).toEqual(count === 2 ? ['201', '200'] : ['201', '200', '202', '203']);
    expect(secretary.nonLocalSocketUrls).toEqual([]);
    await evidence(info, `placements-${f.classId}`, {
      ...f,
      stored,
      previewOrder: order,
      nonLocalSockets: secretary.nonLocalSocketUrls,
    });
    await attachElement(info, `print-preview-${f.classId}`, reportTable);
    await secretary.context.close();
  }
});

test('MYK9-3773 throwaway: deliberate proof failure', () => expect(1).toBe(2));

test('judge scoring persists the only entry after reload (MYK9-1246)', async ({
  browser,
}, info) => {
  const client = isolatedClient();
  const f = await scenario(client, 1);
  const path = `/at-show/${f.showId}/class/${f.classId}`;
  const judge = await rolePage(browser, 'JUDGE', `${path}/score/${f.willowId}`);
  const page = judge.page;
  await expect(page.getByTestId('result-Q')).toBeVisible();
  await page.getByTestId('result-Q').click();
  await page.getByRole('textbox', { name: /time$/i }).first().fill('01:02.03');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /Confirm & Submit/i }).click();
  await expect
    .poll(async () => (await row(client, f.willowId)).result_status, { timeout: 60_000 })
    .toBe('qualified');
  expect(await row(client, f.willowId)).toMatchObject({
    search_time_seconds: 62.03,
    total_faults: 0,
    is_scored: true,
  });
  await expect.poll(async () => (await replica(page, f.willowId)).pending.length).toBe(0);
  await page.goto(path);
  await expect(page.getByRole('button', { name: /^Completed/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^Completed/ }).click();
  const willow = judgeRow(page, 'Willow');
  await expect(willow).toContainText('1st');
  await expect(willow).toContainText(/1:02\.03|62\.03/);
  expect(judge.nonLocalSocketUrls).toEqual([]);
  await evidence(info, 'judge-single-after-reload', {
    ...f,
    sql: await row(client, f.willowId),
    replica: await replica(page, f.willowId),
  });
  await screenshot(page, info, 'judge-single-after-reload');
});
