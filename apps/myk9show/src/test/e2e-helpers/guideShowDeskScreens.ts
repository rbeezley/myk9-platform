import type { Page } from '@playwright/test';
import { waitForScreenText } from './renderedText';

/**
 * MYK9-2415: the secretary's Show Desk screens past the class list: the trial and class menus,
 * the panels they open, and the paper scoring page. Each is opened from a freshly loaded Show
 * Desk, read and closed. Nothing is sorted, saved, scored or printed. A screen names the text it
 * must show, so a click that opens nothing, or the wrong thing, is reported and not kept.
 */
const OVERLAY = '[role="menu"], [role="dialog"], [role="alertdialog"]';

interface ShowDeskScreen {
  screen: string;
  open: (page: Page) => Promise<void>;
  shows: RegExp;
  /** Where the text is read; absent means the whole page. */
  scope?: string;
}

const trialMenu = (page: Page) =>
  page
    .getByRole('button', { name: /^Trial actions for Trial 1/ })
    .first()
    .click();
const classMenu = (page: Page) =>
  page
    .getByRole('button', { name: /^Actions for (?!#)/ })
    .first()
    .click();
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name }).click();

/**
 * Opens the first dog row's menu and picks `name`. The desk can re-render as its class data lands
 * and close a menu at any moment, even between seeing the item and clicking it, so opening and
 * clicking are retried together.
 */
async function dogRowMenuItem(page: Page, name: string) {
  const open = () =>
    page
      .getByRole('button', { name: /^Actions for #/ })
      .first()
      .click();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await open();
    try {
      await page.getByRole('menuitem', { name }).click({ timeout: 5_000 });
      return;
    } catch {
      await page.keyboard.press('Escape');
    }
  }
  await open();
  await page.getByRole('menuitem', { name }).click();
}

export const SHOW_DESK_SCREENS: readonly ShowDeskScreen[] = [
  {
    screen: 'show desk: trial menu',
    open: trialMenu,
    shows: /^Print before-trial packet$/,
    scope: OVERLAY,
  },
  {
    screen: 'show desk: class menu',
    open: classMenu,
    shows: /^Auto-sort run order$/,
    scope: OVERLAY,
  },
  {
    screen: 'show desk: auto-sort choices',
    open: async page => {
      await classMenu(page);
      await menuItem(page, 'Auto-sort run order');
    },
    shows: /^Armband ↑$/,
    scope: OVERLAY,
  },
  {
    // Edit class is an item in the focused class's Actions menu (MYK9-1796).
    screen: 'show desk: Edit class panel',
    open: async page => {
      await classMenu(page);
      await menuItem(page, 'Edit class');
    },
    shows: /^Show day$/,
    scope: '[role="dialog"]',
  },
  {
    screen: 'show desk: Edit class, expected start',
    open: async page => {
      await classMenu(page);
      await menuItem(page, 'Edit class');
      // The button names the current time, or "not set" when the class has none.
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /^Expected start: .*Change expected start$/ })
        .first()
        .click();
    },
    shows: /^Revised expected start$/,
    scope: '[role="dialog"]',
  },
  {
    screen: 'show desk: Edit Trial panel',
    open: async page => {
      await trialMenu(page);
      await menuItem(page, 'Edit Trial');
    },
    shows: /^Trial Information$/,
    scope: '[role="dialog"]',
  },
  {
    screen: 'show desk: before-trial packet',
    open: async page => {
      await trialMenu(page);
      await menuItem(page, 'Print before-trial packet');
    },
    shows: /^Save as PDF$/,
    scope: '[role="dialog"]',
  },
  {
    // A finished class shows its checklist: the post step and the print records.
    screen: 'show desk: completed class checklist',
    open: page =>
      page
        .getByRole('button', { name: /^Buried Excellent$/ })
        .first()
        .click(),
    shows: /^Post and print results$/,
  },
  {
    // The Finish tab's Submit results step, reached by its address.
    screen: 'show desk: Submit results',
    open: async page => {
      await page.goto(`${new URL(page.url()).pathname}/results?step=submit`);
      await page.getByText('Closeout guidance').first().waitFor();
    },
    shows: /Closeout guidance/,
  },

  {
    screen: 'show desk: dog row, Change class',
    open: page => dogRowMenuItem(page, 'Change class'),
    shows: /^Select class$/,
    scope: '[role="dialog"]',
  },
  {
    screen: 'show desk: dog row, Change handler',
    open: page => dogRowMenuItem(page, 'Change handler'),
    shows: /^Save Changes$/,
    scope: '[role="dialog"]',
  },
  {
    screen: 'show desk: Score this class',
    open: async page => {
      await classMenu(page);
      await menuItem(page, 'Score this class');
    },
    shows: /^Pre-fill:$/,
  },
];

export const SHOW_DESK_SCREEN_NAMES: readonly string[] = SHOW_DESK_SCREENS.map(s => s.screen);

type Capture = (screen: string, scope?: string) => Promise<string[]>;

/** Walks the Show Desk screens and records each through `capture`; returns what was not recorded. */
export async function walkShowDeskScreens(
  page: Page,
  showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  await page.goto(`/shows/${showId}`);
  await waitForScreenText(page);
  const focusLink = page.locator('a[href*="focus="]').first();
  if (await focusLink.count()) {
    await focusLink.click();
  } else {
    await page
      .getByRole('button', { name: /^(Buried|Interior) (Novice|Advanced)$/ })
      .first()
      .click();
  }
  await page
    .getByRole('button', { name: /^Actions for #/ })
    .first()
    .waitFor({ timeout: 20_000 });
  await waitForScreenText(page);
  const desk = page.url();
  for (const screen of SHOW_DESK_SCREENS) {
    try {
      await page.goto(desk);
      await page
        .getByRole('button', { name: /^Actions for #/ })
        .first()
        .waitFor({ timeout: 20_000 });
      await screen.open(page);
      if (screen.scope) await page.locator(screen.scope).first().waitFor({ timeout: 10_000 });
      const lines = await capture(screen.screen, screen.scope);
      if (!lines.some(line => screen.shows.test(line))) {
        missed.push(`${screen.screen} (${screen.shows} is not on screen)`);
      }
    } catch (error) {
      missed.push(`${screen.screen} (${String(error).slice(0, 120)})`);
    }
  }
  return missed;
}
