/**
 * MYK9-3867 — the class step refuses the class pairs UKC Nosework forbids (MYK9-3826), against the
 * seeded UKC trial: A and B of Container Novice and Container Advanced.
 *
 * One pick, Container Novice A, breaks all three rules at once, one per remaining Container class.
 * Nothing is submitted and no Stripe session opens. The exhibitor's pick writes a cart line, which
 * the test releases through the UI.
 */

import { expect, test, type Page } from '@playwright/test';
import { signInAsExhibitor } from '../helpers/testUsers';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary } from '../uat/shared/auth';
import { applyRegistrationClock, searchForSeededDog, SEEDED_SEARCH_DOGS } from './seedRoster';
import {
  chipById,
  clickClearOfStickyChrome,
  selectFirstDogAndContinue,
  waitForChipsToSettle,
} from './wizardChips';

test.describe.configure({ mode: 'serial', timeout: 180000 });

const SHOW_ID = 'dededede-0000-0000-0000-000000000011';
const classId = (suffix: string) => `dec1a55e-0000-0000-0000-0000000000${suffix}`;
const NOVICE_A = `chip-${classId('41')}`;
const REFUSED = [
  { id: `chip-${classId('47')}`, reason: 'UKC allows only one section, A or B, of a class' },
  { id: `chip-${classId('48')}`, reason: 'UKC does not allow two A section classes' },
  { id: `chip-${classId('49')}`, reason: 'UKC does not allow a B section class above' },
];

/** Pick Container Novice A, check the three refusals, then take the pick back. */
async function expectForbiddenPairsRefused(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
    timeout: 30000,
  });
  await waitForChipsToSettle(page);

  const noviceA = chipById(page, NOVICE_A);
  await clickClearOfStickyChrome(page, noviceA);
  await expect(noviceA.and(page.locator('[data-checked]'))).toHaveCount(1, { timeout: 25000 });

  for (const { id, reason } of REFUSED) {
    await expect(chipById(page, id)).toBeDisabled();
    await expect(
      page.getByText(new RegExp(`${reason}.*Not with Container Novice A`))
    ).toBeVisible();
  }

  await clickClearOfStickyChrome(page, noviceA);
  await expect(noviceA.and(page.locator('[data-checked]'))).toHaveCount(0, { timeout: 25000 });
  for (const { id } of REFUSED) await expect(chipById(page, id)).toBeEnabled();
}

test('the exhibitor wizard says why a forbidden pair cannot be picked', async ({ page }) => {
  await signInAsExhibitor(page, `/shows/${SHOW_ID}/register`);
  await selectFirstDogAndContinue(page);
  await expectForbiddenPairsRefused(page);
});

test('secretary Add entry says why a forbidden pair cannot be picked', async ({ page }) => {
  await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
  await applyRegistrationClock(page);
  await signInAsSecretary(page, `/secretary/register/${SHOW_ID}`);
  await page.goto(`/secretary/register/${SHOW_ID}`, { waitUntil: 'domcontentloaded' });
  await searchForSeededDog(page, SEEDED_SEARCH_DOGS.willow);
  await page.getByRole('checkbox', { name: /^Select Willow$/i }).click();
  await clickClearOfStickyChrome(page, page.getByRole('button', { name: /^Next/ }));
  await expectForbiddenPairsRefused(page);
});
