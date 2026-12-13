import { expect, test, type Page } from '@playwright/test';
import { disposableClass, registerDisposableProofHooks } from './disposableClass';
import {
  evidence,
  isolatedClient,
  rolePage,
  row,
  screenshot,
  setState,
} from './showDayProof.helpers';

/**
 * MYK9-2509 (MYK9-1942 Phase 5): the two-browser handoff. A secretary on Show Desk at laptop
 * width and an exhibitor on Ringside at 375 px, on the isolated stack, with disposable entries.
 *
 * The exhibitor checks in. The secretary opens Score this class from Show Desk's class menu,
 * scores the dogs, and returns through the scoresheet's own back control, which must reopen Show
 * Desk with the same class focused. Meanwhile the exhibitor's open page (no reload) must show the
 * place in line change and then the preliminary result arrive. Neither role is offered a link to
 * the class page on the way: it is for released results, not for running the day.
 *
 * Kept off shared staging on purpose: it scores and completes a class, which other suites rely on.
 */
registerDisposableProofHooks();

const PHONE = { width: 375, height: 812 } as const;
const LAPTOP = { width: 1440, height: 900 } as const;
const ARRIVES_WITHIN_MS = 60_000;

/**
 * The class page of ANY class: `/classes/:id` (a redirect for old links) or
 * `.../trials/:trial/classes/:id`. The disposable class sits in the shared fixture show beside
 * its other classes, so the rule is not narrowed to the walk's own class id.
 */
const CLASS_PAGE = /^(?:\/shows\/[^/]+\/trials\/[^/]+)?\/classes\/[^/]+(?:\/|$)/;

/** Anchors on the page that point at the class page. Empty is the whole claim. */
async function classPageLinks(page: Page) {
  return page.evaluate(
    ({ source }) => {
      const pattern = new RegExp(source);
      return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .map(a => new URL(a.href, window.location.href).pathname)
        .filter(path => pattern.test(path));
    },
    { source: CLASS_PAGE.source }
  );
}

/** The class's own schedule row, by the anchor id Show Desk gives it, when it is the focused one. */
function pressedRow(page: Page, classId: string) {
  return page.locator(
    `[id="cockpit-anchor-${classId}"] button[data-selects-row][aria-pressed="true"]`
  );
}

/** The class's Actions button: its name is element, level and section, and the section is the id. */
function actionsName(classId: string) {
  return `Actions for Container Novice D${classId}`;
}

/** Every URL the page lands on, so a button that navigates (not just a link) is caught too. */
function recordNavigations(page: Page) {
  const urls: string[] = [];
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) urls.push(new URL(frame.url()).pathname);
  });
  return urls;
}

test('exhibitor phone follows a secretary scoring from Show Desk, and Back returns to the class (MYK9-2509)', async ({
  browser,
}, info) => {
  test.setTimeout(8 * 60_000);
  const client = isolatedClient();
  const f = await disposableClass(client, 2);
  const [willowId, cooperId] = f.ids as [string, string];
  // Cooper runs first and is already waiting; Willow, the exhibitor's dog, is second and not yet
  // checked in. So her place changes twice: when she checks in, and when Cooper is scored.
  await setState(client, cooperId, { run_order: 1 });
  await setState(client, willowId, { run_order: 2, check_in_status: 'no-status' });

  const exhibitor = await rolePage(browser, 'DEMO_EXHIBITOR', `/at-show/${f.showId}`, PHONE);
  const secretary = await rolePage(
    browser,
    'SECRETARY',
    `/shows/${f.showId}?focus=${f.classId}`,
    LAPTOP
  );
  const exhibitorUrls = recordNavigations(exhibitor.page);
  const secretaryUrls = recordNavigations(secretary.page);
  const phone = exhibitor.page;
  const desk = secretary.page;

  try {
    const ownRow = phone.getByTestId(`at-show-my-entry-${willowId}`);
    const place = ownRow.getByTestId('at-show-my-entry-place');
    const result = ownRow.getByRole('group', { name: 'Result', exact: true });

    // The phone's document must survive the whole walk: a reload would clear this marker.
    const marker = await phone.evaluate(() => {
      const id = crypto.randomUUID();
      (window as unknown as { __handoffDoc?: string }).__handoffDoc = id;
      return id;
    });

    // 1. The exhibitor checks in on the phone and is second in line behind Cooper.
    await expect(ownRow).toBeVisible({ timeout: 60_000 });
    await ownRow.getByRole('button', { name: /^Check in Willow/ }).click();
    await expect
      .poll(async () => (await row(client, willowId)).check_in_status, { timeout: 30_000 })
      .toBe('checked-in');
    await expect(place).toContainText(/1 dog ahead/, { timeout: ARRIVES_WITHIN_MS });
    await expect(result).toHaveCount(0);
    expect(await classPageLinks(phone)).toEqual([]);
    await screenshot(phone, info, 'handoff-phone-checked-in');

    // 2. The secretary opens Score this class from the class's own Actions menu on Show Desk.
    await expect(pressedRow(desk, f.classId)).toBeVisible({
      timeout: 60_000,
    });
    expect(await classPageLinks(desk)).toEqual([]);
    await desk.getByRole('button', { name: actionsName(f.classId), exact: true }).click();
    const scoreThisClass = desk.getByRole('menuitem', { name: 'Score this class' });
    expect(await classPageLinks(desk)).toEqual([]);
    await scoreThisClass.click();
    await expect(desk).toHaveURL(new RegExp(`/scoring/classes/${f.classId}/entries`));
    await expect(
      desk.getByRole('heading', { name: 'Container Novice A', exact: true })
    ).toBeVisible({
      timeout: 60_000,
    });
    await expect(desk.getByRole('button', { name: /Cooper/ })).toBeVisible();
    expect(await classPageLinks(desk)).toEqual([]);

    // 3. Cooper is scored: the exhibitor's open page moves Willow up, with no reload.
    await scoreEntry(desk, 'Cooper', '10001');
    await expect
      .poll(async () => (await row(client, cooperId)).is_scored, { timeout: 60_000 })
      .toBe(true);
    await expect(place).not.toContainText(/1 dog ahead/, { timeout: ARRIVES_WITHIN_MS });
    await expect(place).toContainText(/Next up|1st/);
    await expect(result).toHaveCount(0);
    expect(await classPageLinks(phone)).toEqual([]);
    await screenshot(phone, info, 'handoff-phone-next-up');

    // 4. Willow is scored. The result is withheld from the exhibitor until the class is posted.
    await scoreEntry(desk, 'Willow', '10203');
    await expect
      .poll(async () => (await row(client, willowId)).result_status, { timeout: 60_000 })
      .toBe('qualified');
    await expect(ownRow).toContainText('Results not posted yet', { timeout: ARRIVES_WITHIN_MS });
    await expect(result).toHaveCount(0);
    expect(await classPageLinks(desk)).toEqual([]);
    expect(await classPageLinks(phone)).toEqual([]);

    // 5. The secretary returns through the scoresheet's own back control: Show Desk, same class.
    await desk.getByRole('button', { name: 'Back to show' }).click();
    await expect(desk).toHaveURL(new RegExp(`/shows/${f.showId}\\?.*focus=${f.classId}`));
    await expect(pressedRow(desk, f.classId)).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      desk.getByRole('button', { name: actionsName(f.classId), exact: true })
    ).toBeVisible();
    expect(await classPageLinks(desk)).toEqual([]);
    expect(await classPageLinks(phone)).toEqual([]);
    await screenshot(desk, info, 'handoff-desk-back');

    // Until the post, neither role was offered the class page, by link or by navigation. After it
    // the class is released, and a link to its results page is allowed.
    expect(exhibitorUrls.filter(path => CLASS_PAGE.test(path))).toEqual([]);
    expect(secretaryUrls.filter(path => CLASS_PAGE.test(path))).toEqual([]);

    // 6. Still on Show Desk, she posts the class: the exhibitor's open page shows the preliminary result.
    await desk.getByRole('button', { name: /^Post( and print)? results$/ }).click();
    await expect
      .poll(
        async () => {
          const { data } = await client
            .from('classes')
            .select('results_released_at')
            .eq('id', f.classId)
            .single();
          return data?.results_released_at ?? null;
        },
        { timeout: 60_000 }
      )
      .not.toBeNull();
    await expect(result.getByTestId('own-result-line')).toHaveText(/^Qualified, 1:02\.03/, {
      timeout: ARRIVES_WITHIN_MS,
    });
    await expect(result.getByText('preliminary', { exact: true })).toBeVisible();
    // The exhibitor's document was never reloaded: the marker set before check-in is still there.
    expect(
      await phone.evaluate(() => (window as unknown as { __handoffDoc?: string }).__handoffDoc)
    ).toBe(marker);
    await screenshot(phone, info, 'handoff-phone-result');
    await screenshot(desk, info, 'handoff-desk-posted');

    expect(phone.url()).toContain(`/at-show/${f.showId}`);
    for (const role of [exhibitor, secretary]) expect(role.nonLocalSocketUrls).toEqual([]);
    await evidence(info, 'two-browser-handoff', {
      showId: f.showId,
      classId: f.classId,
      exhibitorUrls,
      secretaryUrls,
      willow: await row(client, willowId),
      cooper: await row(client, cooperId),
    });
  } finally {
    await exhibitor.context.close();
    await secretary.context.close();
  }
});

/** Paper scoresheet, split view: pick the dog, mark it Qualified, type the time, save. */
async function scoreEntry(page: Page, dog: string, time: string) {
  await page.getByRole('button', { name: new RegExp(dog) }).click();
  await page.locator('button[aria-label="Q"]').filter({ hasText: 'Qualified' }).click();
  await page.getByLabel('Search Time', { exact: true }).fill(time);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
}
