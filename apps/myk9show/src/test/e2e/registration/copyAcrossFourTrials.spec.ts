/**
 * MYK9-3171 — "Apply to all trials" and "Same as previous trial" on a show whose four trials
 * really do share classes.
 *
 * Heartland's seed shares no element and level between trials, so `copyClassesAcrossTrials.spec`
 * can only show the "nothing to copy" outcome. This spec adds disposable Buried Advanced A and B
 * classes across all four trials (see `copyAcrossTrialsFixture.ts`): both divisions in trials 1
 * and 2, only A in trial 3 at $35, A full and B open in trial 4. Willow is entered in two seed
 * classes already and Ranger is the second dog on the same step.
 *
 * It asserts what lands in the cart (exact class ids and fees, read with the service key), what
 * the panel says was left out and why, that Undo takes back only what the copy added, and that
 * Ranger and Willow's existing entries are untouched. Run at 1280 and 375 wide. Skips unless the
 * target is the isolated stack; the fixture classes and their cart lines are removed afterwards.
 */

import { expect, test, type Page } from '@playwright/test';
import { signInAsExhibitor } from '../helpers/testUsers';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import {
  cartLines,
  createCopyFixture,
  DOGS,
  removeCopyFixture,
  SHOW_ID,
  untouchedState,
  type CopyFixture,
} from './copyAcrossTrialsFixture';
import { chipById, clickClearOfStickyChrome, selectedClassChips } from './wizardChips';

test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.skip(!isIsolatedTarget(), 'writes fixture classes: isolated Supabase target only');

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 375, height: 812 },
] as const;

async function openClassStepWithBothDogs(page: Page): Promise<void> {
  await signInAsExhibitor(page, `/shows/${SHOW_ID}/register`);
  await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
    timeout: 20_000,
  });
  // Willow first, so her classes are the ones on screen and the copy buttons act for her.
  for (const name of ['Willow', 'Ranger']) {
    await clickClearOfStickyChrome(page, page.getByRole('checkbox', { name: `Select ${name}` }));
  }
  await clickClearOfStickyChrome(page, page.getByRole('button', { name: /^Next$/ }));
  await expect(page.getByRole('heading', { name: 'Select Classes', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  // Availability and existing entries arrive after the chips render, and a copy decides from
  // them: wait until trial 4's full class and Willow's seed entry both show.
  await expect(page.getByText('Full', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Already entered', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

/** Willow's chip for a fixture class; Ranger's section is collapsed, so the id is unique. */
function chipFor(page: Page, classId: string) {
  return chipById(page, `chip-${classId}`).first();
}

async function pick(page: Page, classId: string): Promise<void> {
  const chip = chipFor(page, classId);
  await clickClearOfStickyChrome(page, chip);
  await expect(chip.and(page.locator('[data-checked]'))).toHaveCount(1, { timeout: 25_000 });
}

const lineKeys = (lines: Awaited<ReturnType<typeof cartLines>>) =>
  lines.map(l => `${l.dog_id}:${l.class_id}:${l.entry_fee_cents}`).sort();

for (const viewport of VIEWPORTS) {
  test.describe(`copy classes across four trials, ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    let admin: ReturnType<typeof getIsolatedAdminClient>;
    let fixture: CopyFixture;
    let created = false;
    let before: Awaited<ReturnType<typeof untouchedState>>;

    test.beforeEach(async () => {
      test.skip(
        test.info().project.name !== 'chromium',
        'one project: the fixture classes and the exhibitor cart are shared'
      );
      admin = getIsolatedAdminClient();
      created = false;
      fixture = await createCopyFixture(admin);
      created = true;
      before = await untouchedState(admin, fixture);
    });

    test.afterEach(async () => {
      // createCopyFixture cleans up after itself when it throws, so only a built fixture is removed.
      if (created) await removeCopyFixture(admin, fixture);
      created = false;
    });

    async function expectNothingElseChanged(): Promise<void> {
      const after = await untouchedState(admin, fixture);
      expect(after.cartLines, 'no other cart line, Ranger included, was added or removed').toEqual(
        before.cartLines
      );
      expect(after.entries, 'existing entries are untouched').toEqual(before.entries);
      const ranger = await cartLines(
        admin,
        fixture.classes.map(c => c.id)
      );
      expect(
        ranger.filter(l => l.dog_id === DOGS.Ranger),
        'Ranger has no fixture class in her cart'
      ).toEqual([]);
    }

    test('Apply to all trials adds the matching classes, says why the rest were left, and Undo takes only those back', async ({
      page,
    }) => {
      const a1 = fixture.find('t1', 'A');
      const b1 = fixture.find('t1', 'B');
      await openClassStepWithBothDogs(page);
      await pick(page, a1.id);
      await pick(page, b1.id);

      const apply = page.getByRole('button', { name: /Apply to all trials/ }).first();
      await expect(apply).toHaveText('Add these 2 classes to 3 trials');
      await apply.scrollIntoViewIfNeeded();
      if (viewport.name === 'phone') {
        const box = await apply.boundingBox();
        expect(box?.height ?? 0, 'tap target at least 44px tall').toBeGreaterThanOrEqual(44);
      }
      await clickClearOfStickyChrome(page, apply);

      const result = page.getByTestId('class-copy-result');
      await expect(result).toBeVisible({ timeout: 30_000 });
      await expect(result).toContainText('Added 4 classes for Willow in 3 trials.');
      // Trial 3 has no division B; trial 4's division A is full with no wait list.
      await expect(result).toContainText('2 not copied');
      await expect(result).toContainText('Buried Advanced B: Not offered in this trial.');
      await expect(result).toContainText(/Buried Advanced A: .*full/i);

      const expected = [
        [a1, 3000],
        [b1, 3000],
        [fixture.find('t2', 'A'), 3000],
        [fixture.find('t2', 'B'), 3000],
        [fixture.find('t3', 'A'), 3500],
        [fixture.find('t4', 'B'), 3000],
      ] as const;
      const all = fixture.classes.map(c => c.id);
      await expect
        .poll(async () => lineKeys(await cartLines(admin, all)), { timeout: 25_000 })
        .toEqual(expected.map(([cls, cents]) => `${DOGS.Willow}:${cls.id}:${cents}`).sort());
      await expect.poll(() => selectedClassChips(page).count()).toBe(6);
      if (viewport.name === 'phone') {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow, 'no sideways scroll on a phone').toBeLessThanOrEqual(0);
      }

      // Undo takes back the four copied classes and keeps the two the exhibitor picked.
      await clickClearOfStickyChrome(page, result.getByRole('button', { name: 'Undo' }));
      await expect(result).toBeHidden({ timeout: 30_000 });
      await expect
        .poll(async () => lineKeys(await cartLines(admin, all)), { timeout: 25_000 })
        .toEqual([`${DOGS.Willow}:${a1.id}:3000`, `${DOGS.Willow}:${b1.id}:3000`].sort());
      await expect.poll(() => selectedClassChips(page).count()).toBe(2);
      await expectNothingElseChanged();
    });

    test('Same as previous trial copies one trial at a time and explains each gap', async ({
      page,
    }) => {
      const a1 = fixture.find('t1', 'A');
      const b1 = fixture.find('t1', 'B');
      await openClassStepWithBothDogs(page);
      await pick(page, a1.id);
      await pick(page, b1.id);
      const previous = page.getByRole('button', { name: /^Same as previous trial/ });
      // Only trial 2 holds a class in the trial before it, so only its button shows so far.
      await expect(previous).toHaveCount(1);
      const result = page.getByTestId('class-copy-result');

      // Trial 2 offers both divisions. Willow's seed entry (Interior Advanced) has no twin there, and is the one thing not copied.
      await clickClearOfStickyChrome(page, previous.nth(0));
      await expect(result).toContainText('Added 2 classes for Willow', { timeout: 30_000 });
      await expect(result).toContainText('1 not copied');
      await expect(result).toContainText('Interior Advanced: Not offered in this trial.');
      await clickClearOfStickyChrome(page, result.getByRole('button', { name: 'Dismiss' }));
      await expect(result).toBeHidden({ timeout: 25_000 });

      // Trial 3 now has a trial before it that holds classes, so its button appears.
      await expect(previous).toHaveCount(2);
      // Trial 3 offers division A at a different price and has no B.
      await clickClearOfStickyChrome(page, previous.nth(1));
      await expect(result).toContainText('Added 1 class for Willow', { timeout: 30_000 });
      await expect(result).toContainText('Buried Advanced B: Not offered in this trial.');
      await clickClearOfStickyChrome(page, result.getByRole('button', { name: 'Dismiss' }));
      await expect(result).toBeHidden({ timeout: 25_000 });

      // Trial 4 copies trial 3's only class, which is full there.
      await expect(previous).toHaveCount(3);
      await clickClearOfStickyChrome(page, previous.nth(2));
      await expect(result).toContainText('Nothing new to add for Willow', { timeout: 30_000 });
      await expect(result).toContainText(/Buried Advanced A: .*full/i);
      await expect(result.getByRole('button', { name: 'Undo' })).toHaveCount(0);

      const all = fixture.classes.map(c => c.id);
      await expect
        .poll(async () => lineKeys(await cartLines(admin, all)), { timeout: 25_000 })
        .toEqual(
          [
            [a1, 3000],
            [b1, 3000],
            [fixture.find('t2', 'A'), 3000],
            [fixture.find('t2', 'B'), 3000],
            [fixture.find('t3', 'A'), 3500],
          ]
            .map(([cls, cents]) => `${DOGS.Willow}:${(cls as typeof a1).id}:${cents}`)
            .sort()
        );
      await expectNothingElseChanged();
    });
  });
}
