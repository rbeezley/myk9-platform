import type { Page } from '@playwright/test';
import { waitForScreenText } from './renderedText';

/**
 * MYK9-2415: the club admin's Members tab: the Add menu, each person's action menu, the View
 * choices and the dialogs those open. Every dialog is read and then cancelled or closed; nothing
 * is added, changed, appointed or removed.
 */
const MEMBER = 'Pat Donovan';
const SECRETARY = 'Jordan Ellis';
const POPUP = '[role="dialog"], [role="alertdialog"]';

export const CLUB_ADMIN_SCREEN_NAMES: readonly string[] = [
  'club members: Add menu',
  'club members: Add member',
  'club members: Add admin by email',
  'club members: Appoint show secretary',
  'club members: Add officer by name',
  'club members: member menu',
  'club members: secretary menu',
  'club members: View choices',
  'club members: Make admin',
  'club members: Set officer title',
  'club members: Remove member',
  'club members: Add committee member',
];

type Capture = (screen: string, scope?: string) => Promise<string[]>;

export async function walkClubAdminScreens(
  page: Page,
  _showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  const check = (screen: string, lines: string[], shows: RegExp) => {
    if (!lines.some(line => shows.test(line))) missed.push(`${screen} (${shows} is not on screen)`);
  };
  await page.goto('/club-admin/members');
  await page.getByRole('tablist').first().waitFor();
  await waitForScreenText(page);

  const openAdd = async () => {
    await page.getByRole('button', { name: /^add$/i }).first().click();
    await page.getByRole('menuitem').first().waitFor();
  };
  const openRow = async (person: string) => {
    await page.getByRole('row').filter({ hasText: person }).getByRole('button').last().click();
    await page.getByRole('menuitem').first().waitFor();
  };
  const closeAll = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    if (await page.locator(POPUP).count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
  };

  await openAdd();
  check(
    'club members: Add menu',
    await capture('club members: Add menu', '[role="menu"]'),
    /^Add member$/
  );
  for (const [item, shows] of [
    ['Add member', /^membership type$/i],
    ['Add admin by email', /^Add admin$/],
    ['Appoint show secretary', /^Appoint show secretary$/],
    ['Add officer by name', /^position$/i],
  ] as const) {
    if (item !== 'Add member') await openAdd();
    await page.getByRole('menuitem', { name: item }).click();
    await page.getByRole('dialog').waitFor();
    check(
      `club members: ${item}`,
      await capture(`club members: ${item}`, '[role="dialog"]'),
      shows
    );
    await closeAll();
    if (item === 'Add member') await openAdd().catch(() => undefined);
    await closeAll();
  }

  await openRow(MEMBER);
  check(
    'club members: member menu',
    await capture('club members: member menu', '[role="menu"]'),
    /^Make admin$/
  );
  await closeAll();
  await openRow(SECRETARY);
  check(
    'club members: secretary menu',
    await capture('club members: secretary menu', '[role="menu"]'),
    /^Revoke show secretary$/
  );
  await closeAll();

  await page.getByRole('combobox').first().click();
  await page.getByRole('option').first().waitFor();
  check(
    'club members: View choices',
    await capture('club members: View choices', '[role="listbox"]'),
    /^Officers \(\d+\)$/
  );
  await closeAll();

  for (const [item, screen, shows] of [
    ['Make admin', 'club members: Make admin', /^Add admin$/],
    ['Set officer title', 'club members: Set officer title', /^position$/i],
    ['Remove Member', 'club members: Remove member', /^Remove member$/],
  ] as const) {
    await openRow(MEMBER);
    await page.getByRole('menuitem', { name: item }).click();
    await page.locator(POPUP).first().waitFor();
    check(screen, await capture(screen, POPUP), shows);
    await closeAll();
  }

  await page.getByRole('button', { name: /add committee member/i }).click();
  await page.getByRole('dialog').waitFor();
  check(
    'club members: Add committee member',
    await capture('club members: Add committee member', '[role="dialog"]'),
    /^Add member$/
  );
  await closeAll();
  return missed;
}
