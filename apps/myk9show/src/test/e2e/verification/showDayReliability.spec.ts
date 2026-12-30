import { expect, test, type Page } from '@playwright/test';
import { performance } from 'node:perf_hooks';
import {
  classPath,
  evidence,
  fixture,
  isolatedClient,
  judgeRow,
  secretaryRow,
  replica,
  reset,
  rolePage,
  row,
  screenshot,
  secretaryPath,
  sessionIdentity,
  setState,
  waiting,
} from './showDayProof.helpers';

// Fail the short matrix before spending an hour on endurance proof.
test.describe.configure({ mode: 'serial' });

// Manual verification: real loopback Supabase, current built app, no clock or transport mocks.
test('canonical queue positions and state-only controls agree across roles (MYK9-992) @rendered-text', async ({
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'isolated-show-day-proof',
    'Use the dedicated manual proof config'
  );
  test.setTimeout(12 * 60_000);
  const client = isolatedClient();
  const buildResponse = await fetch('http://127.0.0.1:4173/build-sha.txt');
  expect(buildResponse.ok).toBe(true);
  const testedBuild = (await buildResponse.text()).trim();
  expect(testedBuild).toBe(process.env.MYK9_SHOW_DAY_SOURCE_SHA);
  const f = await fixture(client);
  await reset(client, f);
  const cases = [
    {
      name: 'null',
      fields: { ...waiting, run_order: null },
      exhibitor: /not posted|position pending/i,
    },
    { name: 'gapped', fields: { ...waiting, run_order: 101 }, exhibitor: /1 dog ahead/ },
    {
      name: 'in-ring',
      fields: { ...waiting, run_order: 101, check_in_status: 'in-ring', is_in_ring: true },
      exhibitor: /in the ring/i, // CHECK_IN_STATE_WORDS.in-ring (MYK9-2093)
    },
    {
      name: 'pulled',
      fields: { ...waiting, run_order: 101, check_in_status: 'pulled' },
      exhibitor: /pulled at the show/i, // CHECK_IN_STATE_WORDS.pulled (MYK9-2093)
    },
    {
      name: 'completed',
      fields: {
        ...waiting,
        run_order: 101,
        check_in_status: 'completed',
        is_scored: true,
        result_status: 'qualified',
        search_time_seconds: 61.23,
      },
      exhibitor: /scored/i, // results not posted yet, so no Q (MYK9-2709)
    },
  ];
  try {
    for (const scenario of cases)
      await test.step(scenario.name, async () => {
        const stored = await setState(client, f.willowId, scenario.fields);
        const secretary = await rolePage(browser, 'SECRETARY', secretaryPath(f));
        const judge = await rolePage(browser, 'JUDGE', classPath(f));
        const exhibitor = await rolePage(browser, 'DEMO_EXHIBITOR', `/at-show/${f.showId}`);
        try {
          const secRow = secretaryRow(secretary.page, 'Willow');
          const ringRow = judgeRow(judge.page, 'Willow');
          const ownRow = exhibitor.page.getByTestId(`at-show-my-entry-${f.willowId}`);
          // Pulled dogs sit in the entry list's one collapsed group. Anchored on the count, not
          // the group's name: #3718 renamed it and left this walk red (MYK9-1792).
          if (scenario.name === 'pulled')
            await judge.page
              .locator('details > summary')
              .filter({ hasText: /\(1\)$/ })
              .click();
          if (scenario.name === 'completed')
            await judge.page.getByRole('button', { name: /^Completed/ }).click();
          for (const entryRow of [secRow, ringRow, ownRow]) {
            await expect(entryRow).toHaveCount(1);
            await expect(entryRow).toBeVisible();
            await expect(entryRow).not.toContainText(/\b101(?:st|th)?(?: up)?\b/);
          }
          const status = scenario.fields.check_in_status;
          const statusLabel =
            status === 'checked-in'
              ? /checked[- ]in/i
              : status === 'in-ring'
                ? /in (the )?ring/i
                : new RegExp(status, 'i');
          // Show Desk's check-in and run-status cells; a scored dog reads Scored there.
          await expect(secRow).toContainText(
            status === 'completed' ? /completed|scored/i : statusLabel
          );
          await expect(ownRow).toContainText(scenario.exhibitor);
          if (scenario.name === 'completed') {
            await expect(secRow.getByTestId('class-entry-result')).toContainText('Q');
            await expect(ringRow.getByText('Q', { exact: true })).toBeVisible();
            await expect(ownRow.getByText('Scored', { exact: true })).toBeVisible();
            // The class is scored but not posted: MYK9-2709 holds the result back (MYK9-2808).
            await expect(ownRow.getByTestId('at-show-my-entry-withheld')).toHaveText(
              'Results not posted yet'
            );
          } else
            await expect(ringRow.getByTestId('check-in-button')).toHaveAttribute(
              'aria-label',
              statusLabel
            );
          const terminal = ['in-ring', 'pulled', 'completed'].includes(scenario.name);
          if (terminal) {
            await expect(ownRow.getByTestId('at-show-my-entry-place')).toHaveCount(0);
            // Place-in-line phrases only; "Results not posted yet" is the posting rule, not a
            // queue position (MYK9-2709, MYK9-2808).
            for (const entryRow of [secRow, ringRow, ownRow])
              await expect(entryRow).not.toContainText(
                /\b(?:[0-9]+(?:st|nd|rd|th) up|Next up|position pending|running order not posted)\b/i
              );
          } else
            await expect(ownRow.getByTestId('at-show-my-entry-place')).toContainText(
              scenario.exhibitor
            );
          await expect
            .poll(async () => (await replica(judge.page, f.willowId)).row?.data)
            .toMatchObject({
              // rowToEntry maps SQL NULL to an absent optional runOrder.
              runOrder: scenario.fields.run_order ?? undefined,
              checkInStatus: status,
              isScored: scenario.fields.is_scored,
            });
          const exhibitorText = await ownRow.innerText();
          const secretaryText = await secRow.innerText();
          const judgeText = await ringRow.innerText();
          if (scenario.name === 'gapped') {
            const sheetNames = await secretary.page
              .getByTestId('class-entries-table')
              .getByText(/^(Cooper|Willow)$/)
              .allTextContents();
            expect(sheetNames).toEqual(['Cooper', 'Willow']);
            const ringNames = await judge.page
              .getByTestId('dog-card')
              .getByRole('heading')
              .allTextContents();
            expect(ringNames).toEqual(['Cooper', 'Willow']);
          }
          if (scenario.name !== 'null') {
            // The secretary is already on Show Desk, where run order is changed.
            // Run order is changed by dragging a waiting dog's grip on the entries table (MYK9-1872).
            const entriesTable = secretary.page.getByTestId('class-entries-table');
            const rowOf = (dog: string) =>
              entriesTable.getByTestId('class-entry-row').filter({ hasText: dog });
            const gripOf = (dog: string) => rowOf(dog).getByTestId('run-order-grip');
            await expect(
              rowOf('Cooper').getByRole('cell', { name: '1', exact: true })
            ).toBeVisible();
            if (!terminal) {
              await expect(
                rowOf('Willow').getByRole('cell', { name: '2', exact: true })
              ).toBeVisible();
              await expect(gripOf('Cooper')).toBeEnabled();
              await expect(gripOf('Willow')).toBeEnabled();
              await expect(entriesTable.getByTestId('run-order-grip')).toHaveCount(2);
            } else {
              // Only Cooper is still waiting, so nothing can be reordered and Willow never moves.
              await expect(entriesTable.getByTestId('run-order-grip')).toHaveCount(0);
              await expect(rowOf('Willow')).toBeVisible();
              if (scenario.name === 'pulled') await expect(rowOf('Willow')).toContainText('Pulled');
            }
            await expect(entriesTable).not.toContainText(/\b101\b/);
            await screenshot(secretary.page, info, scenario.name + '-hand-placement');
          }
          for (const role of [secretary, judge, exhibitor])
            expect(role.nonLocalSocketUrls).toEqual([]);
          expect(await row(client, f.willowId)).toEqual(stored);
          await screenshot(exhibitor.page, info, scenario.name + '-exhibitor');
          await screenshot(judge.page, info, scenario.name + '-judge');
          await screenshot(secretary.page, info, scenario.name + '-secretary');
          await evidence(info, scenario.name, {
            build: testedBuild,
            sql: stored,
            exhibitor: exhibitorText,
            secretary: secretaryText,
            judge: judgeText,
            judgeReplica: await replica(judge.page, f.willowId),
          });
        } finally {
          await secretary.context.close();
          await judge.context.close();
          await exhibitor.context.close();
        }
      });
  } finally {
    await reset(client, f);
  }
});

async function saveScore(page: Page) {
  await page.getByTestId('result-Q').click();
  await page.getByRole('textbox', { name: /time$/i }).first().fill('01:01.23');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /Confirm & Submit/i }).click();
}

test('expired token after 61 real minutes offline still queues and uploads the score (MYK9-1204)', async ({
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'isolated-show-day-proof',
    'Use the dedicated manual proof config'
  );
  test.setTimeout(75 * 60_000);
  const client = isolatedClient();
  const f = await fixture(client);
  await reset(client, f);
  const judge = await rolePage(browser, 'JUDGE', `${classPath(f)}/score/${f.willowId}`);
  const calls: Array<{ status: number; fields: unknown }> = [];
  judge.page.on('response', response => {
    if (
      response.request().method() === 'POST' &&
      response.url().endsWith('/rpc/ringside_update_entry')
    ) {
      const payload = response.request().postDataJSON() as { p_fields?: unknown };
      calls.push({ status: response.status(), fields: payload.p_fields });
    }
  });
  try {
    await expect(judge.page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
    // The sheet is open for a manual score. Leave ring status untouched until an explicit start.
    await expect.poll(async () => (await replica(judge.page, f.willowId)).pending.length).toBe(0);
    await expect.poll(() => judge.socketUrls.length).toBeGreaterThan(0);
    await expect.poll(() => judge.receivedSocketFrames()).toBeGreaterThan(0);
    expect(judge.nonLocalSocketUrls).toEqual([]);
    const buildResponse = await judge.page.request.get('/build-sha.txt');
    expect(buildResponse.ok()).toBe(true);
    const testedBuild = (await buildResponse.text()).trim();
    expect(testedBuild).toBe(process.env.MYK9_SHOW_DAY_SOURCE_SHA);
    const initial = await sessionIdentity(judge.page);
    const baseline = await row(client, f.willowId);
    expect(baseline.is_scored).toBe(false);
    const offlineCallStart = calls.length;
    const wallStart = Date.now();
    const monotonicStart = performance.now();
    await judge.context.setOffline(true);
    expect(await judge.page.evaluate(() => navigator.onLine)).toBe(false);
    const offlineReceivedFrames = judge.receivedSocketFrames();
    await evidence(info, 'offline-start', {
      build: testedBuild,
      wallStart,
      expiresAt: initial.expiresAt,
      userId: initial.userId,
      baseline,
      socketUrls: judge.socketUrls,
      offlineReceivedFrames,
    });
    for (let minute = 1; minute <= 61; minute++) {
      await new Promise(resolve => setTimeout(resolve, 60_000));
      console.log(
        `OFFLINE ENDURANCE ${minute}/61 minutes; elapsed=${Math.round((performance.now() - monotonicStart) / 1000)}s`
      );
    }
    expect(performance.now() - monotonicStart).toBeGreaterThanOrEqual(61 * 60_000);
    expect(judge.receivedSocketFrames()).toBe(offlineReceivedFrames);
    expect(judge.nonLocalSocketUrls).toEqual([]);
    const expired = await sessionIdentity(judge.page);
    expect(expired.userId).toBe(initial.userId);
    expect(expired.expiresAt * 1000).toBeLessThan(Date.now());
    expect(await judge.page.evaluate(() => navigator.onLine)).toBe(false);
    const saveStart = performance.now();
    await saveScore(judge.page);
    // MYK9-2012 replaced the Saved screen with the entry list's "Saved:" line; MYK9-2224: the list
    // must open offline (its chunk is preloaded with the sheet) and say the score is on this device.
    const savedLine = judge.page.getByTestId('saved-score-line');
    await expect(savedLine).toBeVisible({ timeout: 15_000 });
    await expect(savedLine).toContainText(/Saved:.*on this device, not sent yet/);
    expect(performance.now() - saveStart).toBeLessThan(15_000);
    const local = await replica(judge.page, f.willowId);
    expect(local.pending.length).toBeGreaterThan(0);
    expect(local.pending.every(m => m.authUserId === initial.userId)).toBe(true);
    expect(local.row?.data).toMatchObject({
      is_scored: true,
      result_status: 'qualified',
      search_time_seconds: 61.23,
    });
    expect(await row(client, f.willowId)).toEqual(baseline);
    await evidence(info, 'offline-score', {
      wallEnd: Date.now(),
      elapsedMs: performance.now() - monotonicStart,
      receivedFramesWhileOffline: judge.receivedSocketFrames() - offlineReceivedFrames,
      expired,
      local,
      serverStill: baseline,
    });
    await screenshot(judge.page, info, 'expired-offline-local-save');
    await judge.context.setOffline(false);
    await expect
      .poll(async () => (await row(client, f.willowId)).result_status, { timeout: 120_000 })
      .toBe('qualified');
    await expect
      .poll(async () => (await replica(judge.page, f.willowId)).pending.length, {
        timeout: 120_000,
      })
      .toBe(0);
    const uploaded = await row(client, f.willowId);
    expect(uploaded).toMatchObject({
      is_scored: true,
      result_status: 'qualified',
      search_time_seconds: 61.23,
      check_in_status: 'completed',
    });
    expect(uploaded.version).toBeGreaterThan(baseline.version);
    const refreshed = await sessionIdentity(judge.page);
    expect(refreshed.userId).toBe(initial.userId);
    expect(refreshed.expiresAt).toBeGreaterThan(expired.expiresAt);
    expect(refreshed.expiresAt * 1000).toBeGreaterThan(Date.now());
    const scoringCalls = calls.slice(offlineCallStart).filter(call => {
      const fields = call.fields;
      return (
        typeof fields === 'object' &&
        fields !== null &&
        'is_scored' in fields &&
        fields.is_scored === true
      );
    });
    expect(scoringCalls.filter(c => c.status === 409)).toEqual([]);
    expect(scoringCalls.some(c => c.status === 200)).toBe(true);
    const exhibitor = await rolePage(browser, 'DEMO_EXHIBITOR', `/at-show/${f.showId}`);
    const secretary = await rolePage(browser, 'SECRETARY', secretaryPath(f));
    try {
      const ownRow = exhibitor.page.getByTestId(`at-show-my-entry-${f.willowId}`);
      await expect(ownRow).toBeVisible();
      // The class is not posted, so the exhibitor sees the score withheld, not Q or the time
      // (MYK9-2709, MYK9-2808). The secretary's Show Desk still shows the uploaded Q below.
      await expect(ownRow.getByTestId('at-show-my-entry-withheld')).toHaveText(
        'Results not posted yet'
      );
      await expect(ownRow.getByRole('group', { name: 'Result', exact: true })).toHaveCount(0);
      await expect(ownRow).not.toContainText('1:01.23');
      await expect(
        secretaryRow(secretary.page, 'Willow').getByTestId('class-entry-result')
      ).toContainText('Q');
      for (const role of [judge, exhibitor, secretary]) expect(role.nonLocalSocketUrls).toEqual([]);
      await screenshot(exhibitor.page, info, 'uploaded-exhibitor');
      await screenshot(secretary.page, info, 'uploaded-secretary');
      await evidence(info, 'upload-confirmed', {
        uploaded,
        refreshed,
        offlineCallStart,
        scoringCalls,
        calls,
        queue: await replica(judge.page, f.willowId),
      });
    } finally {
      await exhibitor.context.close();
      await secretary.context.close();
    }
  } finally {
    await judge.context.setOffline(false);
    await judge.context.close();
  }
});
