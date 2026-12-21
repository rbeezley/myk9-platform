import type { Page } from '@playwright/test';

/**
 * MYK9-2415: the secretary's Entry Forms screens the walk records, past the list itself. Each is
 * opened, read and closed again; nothing is accepted, rejected, paid or sent. A screen names the
 * text it must show, so a click that opens nothing, or the wrong thing, is reported and not kept.
 */
const OVERLAY =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [data-slot="popover-content"]';
export const ENTRY_FORM = '[aria-label^="Entry form for"]';

export interface EntryFormScreen {
  screen: string;
  /** Opens the screen from the exhibitor form that is already open. */
  open: (form: ReturnType<Page['locator']>) => Promise<void>;
  /** Text the screen must show. */
  shows: RegExp;
}

export const ENTRY_FORM_SCREENS: readonly EntryFormScreen[] = [
  {
    screen: 'entry forms: form menu',
    open: form => form.locator('[aria-label^="More actions for"]').first().click(),
    shows: /^Add private note…$/,
  },
  {
    screen: 'entry forms: payment menu',
    open: form => form.getByRole('button', { name: 'More payment options' }).click(),
    shows: /^Record part payment$/,
  },
  {
    screen: 'entry forms: Cash dialog',
    open: form => form.getByRole('button', { name: 'Record cash payment' }).click(),
    shows: /^Record Cash Payment$/,
  },
  {
    screen: 'entry forms: Check dialog',
    open: form => form.getByRole('button', { name: 'Record check payment' }).click(),
    shows: /^Record Check Payment$/,
  },
  {
    screen: 'entry forms: Change payment menu',
    open: form => form.locator('[aria-label="Change payment"]').click(),
    shows: /^Mark paid$/,
  },
  {
    screen: 'entry forms: Email exhibitor',
    open: form => form.getByRole('button', { name: 'Email Exhibitor' }).click(),
    shows: /^Send Email$/,
  },
  {
    screen: 'entry forms: all of one dog menu',
    open: form => form.locator('[aria-label$=", all entries"]').first().click(),
    shows: /^Pull .+ from all entries$|^Withdraw .+…$/,
  },
  {
    screen: 'entry forms: one entry menu',
    open: form =>
      form
        .locator('button[aria-label^="Actions for"]:not([aria-label$=", all entries"])')
        .first()
        .click(),
    shows: /^Change class…$/,
  },
  {
    screen: 'entry forms: entry status menu',
    open: form => form.locator('button[aria-label*=", change entry status for"]').first().click(),
    shows: /^Mark pending$/,
  },
];

/** The lists the Actions menu opens, each by its address on the Entry Forms page. */
export const ENTRY_LIST_PAGES = [
  {
    screen: 'entry forms: Pulls',
    query: '?tab=exceptions&exception=pulls',
    shows: /^Pull Management$/,
  },
  { screen: 'entry forms: Class changes', query: '?tab=exceptions', shows: /^Class changes$/ },
  {
    screen: 'entry forms: Registration number needed',
    query: '?tab=exceptions&exception=registration-needed',
    shows: /^Registration number needed$/,
  },
  {
    screen: 'entry forms: Waitlist',
    query: '?tab=exceptions&exception=waitlist',
    // The settings form moved to Edit show (MYK9-3185); this list links there.
    shows: /^These settings are in Edit show, on the Waitlist & draw tab\.$/,
  },
] as const;

export const ENTRY_FORM_SCREEN_NAMES: readonly string[] = [
  'entry forms: Filter',
  'entry forms: one form',
  ...ENTRY_FORM_SCREENS.map(s => s.screen),
  ...ENTRY_LIST_PAGES.map(s => s.screen),
];

type Capture = (screen: string, scope?: string) => Promise<string[]>;

/**
 * Walks the Entry Forms screens on the open show and records each through `capture`. Returns what
 * could not be recorded, so the caller can fail the walk instead of writing a record with a hole.
 */
export async function walkEntryFormScreens(
  page: Page,
  showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  const check = (screen: string, lines: string[], shows: RegExp) => {
    if (!lines.some(line => shows.test(line))) missed.push(`${screen} (${shows} is not on screen)`);
  };
  const entries = `/shows/${showId}/entries`;
  await page.goto(entries);
  await page
    .getByRole('button', { name: /^filter/i })
    .first()
    .click();
  check('entry forms: Filter', await capture('entry forms: Filter', OVERLAY), /^Status$/);
  await page.keyboard.press('Escape');

  // The one form with entries to review and money due, so its menus all have something to show.
  await page.getByText('MK9-000001').first().click();
  await page.locator(ENTRY_FORM).getByText('To finish this form').waitFor();
  check(
    'entry forms: one form',
    await capture('entry forms: one form', ENTRY_FORM),
    /^To finish this form$/
  );
  const form = page.locator(ENTRY_FORM);
  for (const screen of ENTRY_FORM_SCREENS) {
    try {
      await screen.open(form);
      check(screen.screen, await capture(screen.screen, OVERLAY), screen.shows);
    } catch {
      missed.push(`${screen.screen} (did not open)`);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  for (const list of ENTRY_LIST_PAGES) {
    await page.goto(`${entries}${list.query}`);
    check(list.screen, await capture(list.screen), list.shows);
  }
  return missed;
}
