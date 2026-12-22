import type { Page } from '@playwright/test';
import { waitForScreenText } from './renderedText';

/**
 * MYK9-2415: the pages an exhibitor sees before signing in, and the first steps of the entry
 * wizard. Nothing is entered: the wizard stops at the class list, and the Add dog panel is closed
 * unsaved. Each screen names text it must show, so a redirect or an empty page is reported, not kept.
 */
type Capture = (screen: string, scope?: string) => Promise<string[]>;

const signedOutPages = (showId: string) =>
  [
    { path: '/sign-in', shows: /^Continue with Google$/ },
    { path: '/sign-up', shows: /Already have an account/ },
    { path: '/', shows: /Find a show/ },
    { path: '/shows', shows: /^Find Shows$/ },
    { path: `/shows/${showId}`, shows: /Heartland Scent Work Classic/ },
    { path: '/clubs', shows: /^Clubs$/ },
  ] as const;

export const SIGNED_OUT_SCREEN_NAMES = signedOutPages('x').map(
  p => `signed out: ${p.path === '/shows/x' ? 'show page' : p.path}`
);
export const WIZARD_SCREEN_NAMES = [
  'exhibitor: register, Add dog',
  'exhibitor: register, Classes step',
];

/** Signed out: each page is opened and read. Returns what was not recorded. */
export async function walkSignedOutScreens(
  page: Page,
  showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  for (const [index, target] of signedOutPages(showId).entries()) {
    const screen = SIGNED_OUT_SCREEN_NAMES[index] as string;
    try {
      await page.goto(target.path);
      await waitForScreenText(page);
      const lines = await capture(screen);
      const finalPath = new URL(page.url()).pathname;
      if (finalPath !== target.path || !lines.some(line => target.shows.test(line))) {
        missed.push(`${screen} (ended on ${finalPath}, or ${target.shows} is not on screen)`);
      }
    } catch {
      missed.push(`${screen} (did not open)`);
    }
  }
  return missed;
}

/** Signed in as an exhibitor: the Add dog panel and the class step of the entry wizard. */
export async function walkWizardScreens(
  page: Page,
  showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  const check = (screen: string, lines: string[], shows: RegExp) => {
    if (!lines.some(line => shows.test(line))) missed.push(`${screen} (${shows} is not on screen)`);
  };
  await page.goto(`/shows/${showId}/register`);
  await waitForScreenText(page);
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByRole('dialog').getByText('Registration Organization').first().waitFor();
  check(
    'exhibitor: register, Add dog',
    await capture('exhibitor: register, Add dog', '[role="dialog"]'),
    /^Find dog$/
  );
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  // The first dog on the list, then Next. No class is chosen, so nothing is entered.
  await page.getByRole('checkbox').first().click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page
    .getByText(/^Classes for /)
    .first()
    .waitFor();
  check(
    'exhibitor: register, Classes step',
    await capture('exhibitor: register, Classes step'),
    /^Classes for /
  );
  return missed;
}

/**
 * MYK9-2415: the exhibitor's entries page, one entry's three actions: Change class, Requirements
 * and Pull or withdraw. Each opens a dialog that is read and closed; nothing is changed.
 */
const POPUP = '[role="dialog"], [role="alertdialog"]';
// MYK9-3294: each class row keeps its secondary actions in one "Options" menu. MYK9-3180: Change
// class and Pull or withdraw are choices inside its "Change or leave this class" door.
const OPTIONS = /^Options for /;
const DOOR = /^Change or leave this class: /;
const ENTRY_ACTIONS = [
  ['Change class', DOOR, /^Move to a different class/],
  ['Requirements', /^Requirements for /, null],
  ['Pull or withdraw', DOOR, /^Pull or withdraw /],
] as const;

export const ENTRY_ACTION_SCREEN_NAMES: readonly string[] = ENTRY_ACTIONS.map(
  ([name]) => `exhibitor entries: ${name}`
);

export async function walkEntryActionScreens(
  page: Page,
  _showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  for (const [name, item, choice] of ENTRY_ACTIONS) {
    await page.goto('/exhibitor/entries');
    await waitForScreenText(page);
    // Not every row offers every item (leave-only rows have no Move choice; unresolved rows no
    // Requirements): open each row's Options until one leads to it.
    const menus = page.getByRole('button', { name: OPTIONS });
    const count = await menus.count();
    let opened = false;
    for (let i = 0; i < count && !opened; i += 1) {
      await menus.nth(i).click();
      const menuItem = page.getByRole('menuitem', { name: item });
      if ((await menuItem.count()) === 0) {
        await page.keyboard.press('Escape');
        continue;
      }
      await menuItem.first().click();
      if (!choice) {
        opened = true;
        continue;
      }
      const option = page.getByRole('button', { name: choice });
      if ((await option.count()) > 0) {
        await option.click();
        opened = true;
      } else {
        await page.keyboard.press('Escape');
      }
    }
    if (!opened) {
      missed.push(`exhibitor entries: ${name} (no row offers it)`);
      continue;
    }
    await page.locator(POPUP).first().waitFor();
    const lines = await capture(`exhibitor entries: ${name}`, POPUP);
    if (lines.length < 2) missed.push(`exhibitor entries: ${name} (the dialog is empty)`);
    await page.keyboard.press('Escape');
  }
  return missed;
}
