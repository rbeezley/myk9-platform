import type { Page } from '@playwright/test';
import { waitForScreenText } from './renderedText';

/**
 * MYK9-2415: the secretary's Message Center panel and its compose form. The panel is opened from
 * the bell, the tab and the compose form are read, the recipient list is opened and closed.
 * Nothing is sent, and no message is opened (opening one marks it read, which is a write).
 */
export const MESSAGE_SCREEN_NAMES: readonly string[] = [
  'message center: panel',
  'message center: Show messages tab',
  'message center: compose',
  'message center: compose, recipient choices',
  'message center: compose, a class',
];

type Capture = (screen: string, scope?: string) => Promise<string[]>;

export async function walkMessageScreens(
  page: Page,
  showId: string,
  capture: Capture
): Promise<string[]> {
  const missed: string[] = [];
  const check = (screen: string, lines: string[], shows: RegExp) => {
    if (!lines.some(line => shows.test(line))) missed.push(`${screen} (${shows} is not on screen)`);
  };
  await page.goto(`/shows/${showId}`);
  await waitForScreenText(page);
  await page
    .getByRole('button', { name: /^Message Center/ })
    .first()
    .click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Compose' }).waitFor();
  check(
    'message center: panel',
    await capture('message center: panel', '[role="dialog"]'),
    /^Compose$/
  );

  await panel.getByRole('tab', { name: /Show messages/ }).click();
  check(
    'message center: Show messages tab',
    await capture('message center: Show messages tab', '[role="dialog"]'),
    /^Search show messages$/
  );

  await panel.getByRole('button', { name: 'Compose' }).click();
  await panel.getByText('Compose show message', { exact: true }).first().waitFor();
  check(
    'message center: compose',
    await capture('message center: compose', '[role="dialog"]'),
    /^Send (to|and email) /
  );

  await panel.getByText('Everyone in show', { exact: true }).first().click();
  await page.getByRole('listbox').waitFor();
  check(
    'message center: compose, recipient choices',
    await capture('message center: compose, recipient choices', '[role="listbox"]'),
    /^Everyone checked in$/
  );
  await page.getByRole('option', { name: 'A class' }).click();
  check(
    'message center: compose, a class',
    await capture('message center: compose, a class', '[role="dialog"]'),
    /^Class$/
  );
  return missed;
}
