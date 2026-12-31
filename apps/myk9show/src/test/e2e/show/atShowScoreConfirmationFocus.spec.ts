import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsJudge } from '../uat/shared/auth';
import { installBrowserDiagnostics } from '../shared/browserDiagnostics';
import {
  installSharedStagingWriteGuard,
  type GuardedRingsideRpcCall,
} from '../helpers/sharedStagingWriteGuard';
import { fillEveryAreaTime } from '../helpers/scoresheetTimes';

/**
 * Suite category: feature-audit.
 *
 * MYK9-3613: keyboard focus stays inside Score Confirmation on the integrated
 * scoresheet (MYK9-3598). Only a real browser shows this: the app root is not
 * walked onto the sheet by the dialog's own focus trap when an animation frame is
 * late, so the sheet must be natively `inert` too. jsdom cannot exercise either.
 *
 * No score is ever sent: Confirm & Submit is never pressed.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000032';
const ENTRY_ID = 'dededede-0000-0000-0000-000000000052';
const SCORE_PATH = `/at-show/${SHOW_ID}/class/${CLASS_ID}/score/${ENTRY_ID}`;

/** More presses than the dialog has stops, so each direction wraps several times. */
const PRESSES = 8;

const saveButton = (page: Page) => page.getByTestId('submit-btn');

/** 'inside', or the element holding focus, so a failure names where it went. */
function focusPosition(dialog: Locator): Promise<string> {
  return dialog.evaluate(element => {
    const active = document.activeElement;
    return element.contains(active) ? 'inside' : (active?.outerHTML.slice(0, 120) ?? 'nothing');
  });
}

async function openReadBack(page: Page): Promise<Locator> {
  await saveButton(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Score Confirmation' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => focusPosition(dialog)).toBe('inside');
  return dialog;
}

async function expectTabHeld(page: Page, dialog: Locator, key: 'Tab' | 'Shift+Tab') {
  const stops = new Set<string>();
  for (let press = 1; press <= PRESSES; press += 1) {
    await page.keyboard.press(key);
    await expect
      .poll(() => focusPosition(dialog), { message: `${key} press ${press}` })
      .toBe('inside');
    stops.add(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }
  // Focus really moved: a trap that swallowed Tab would also read as "inside".
  expect([...stops]).toEqual(expect.arrayContaining(['Cancel', 'Confirm & Submit']));
}

/**
 * The dialog's trap hands focus back on the next animation frame. With none
 * arriving, only an `inert` sheet keeps Tab off its controls.
 */
async function expectSheetHeldWithoutFrames(page: Page, dialog: Locator) {
  await page.evaluate(() => {
    const frames = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    Object.assign(window, { restoreFrames: () => (window.requestAnimationFrame = frames) });
  });
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let press = 1; press <= PRESSES; press += 1) {
      await page.keyboard.press(key);
      const escaped = await dialog.evaluate(element => {
        const active = document.activeElement;
        const held =
          !active ||
          active === document.body ||
          element.contains(active) ||
          active.hasAttribute('data-base-ui-focus-guard');
        return held ? null : active.outerHTML.slice(0, 120);
      });
      expect(escaped, `${key} press ${press} with no animation frames`).toBeNull();
    }
  }
  await page.evaluate(() => (window as unknown as { restoreFrames(): void }).restoreFrames());
}

/** The sheet behind the dialog is out of the accessibility tree and under the backdrop. */
async function expectSheetUnreachable(page: Page) {
  // Role queries skip aria-hidden content, so only the dialog's Cancel is left.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(1);
  const pointerReachesSave = await saveButton(page).evaluate(save => {
    const box = save.getBoundingClientRect();
    return save.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  expect(pointerReachesSave).toBe(false);
}

async function expectBackOnSave(page: Page, dialog: Locator) {
  await expect(dialog).toHaveCount(0);
  await expect(saveButton(page)).toBeFocused();
}

test.describe('Score Confirmation keyboard focus (MYK9-3613)', () => {
  installBrowserDiagnostics(test);

  for (const result of ['Q', 'NQ'] as const) {
    test(`${result}: focus stays in the read-back and returns to Save`, async ({ page }) => {
      const rpcCalls: GuardedRingsideRpcCall[] = [];
      await installSharedStagingWriteGuard(page, {
        ringsideRpcCalls: rpcCalls,
        strictRpcWrites: true,
      });
      await signInAsJudge(page, SCORE_PATH);
      await expect(saveButton(page)).toBeVisible({ timeout: 20_000 });
      if (result === 'Q') await fillEveryAreaTime(page);
      await page.getByTestId(`result-${result}`).click();
      if (result === 'NQ') await page.getByRole('button', { name: 'Incorrect Call' }).click();
      await expect(saveButton(page)).toBeEnabled();

      const dialog = await openReadBack(page);
      await expectSheetUnreachable(page);
      await expectTabHeld(page, dialog, 'Tab');
      await expectTabHeld(page, dialog, 'Shift+Tab');
      await expectSheetHeldWithoutFrames(page, dialog);

      await page.keyboard.press('Escape');
      await expectBackOnSave(page, dialog);

      const reopened = await openReadBack(page);
      // Keyboard press: a tap on the spot just pressed is ignored as a double tap.
      await reopened.getByRole('button', { name: 'Cancel' }).press('Enter');
      await expectBackOnSave(page, reopened);

      expect(rpcCalls.filter(call => call.p_fields?.is_scored === true)).toEqual([]);
    });
  }
});
