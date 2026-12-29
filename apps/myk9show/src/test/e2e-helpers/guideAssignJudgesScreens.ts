import type { Page } from '@playwright/test';

/**
 * MYK9-3698: the Assign judges panel, read with nothing ticked, with a class ticked, and on its
 * search for another judge. Ticking and searching write nothing; Assign is never pressed.
 */
export const ASSIGN_JUDGES_SCREEN_NAMES = [
  'assign judges: opened',
  'assign judges: a class ticked',
  'assign judges: add another judge',
] as const;

export async function walkAssignJudgesScreens(
  page: Page,
  showId: string,
  capture: (screen: string, scope?: string) => Promise<string[]>
): Promise<string[]> {
  const missed: string[] = [];
  // The panel sits on top of Edit show, so read the dialog that holds the judge choice.
  const scope = '[role="dialog"]:has(button[aria-pressed])';
  await page.goto(`/shows/${showId}?edit=true&tab=judges`);
  await page.getByRole('button', { name: 'Assign judges to classes' }).click();
  const panel = page.getByRole('dialog', { name: 'Assign judges' });
  await panel.getByRole('button', { name: /^No judge yet/ }).click();
  const [opened, ticked, adding] = ASSIGN_JUDGES_SCREEN_NAMES;
  await capture(opened, scope);

  // Every open class, so one that has a judge is among them and "No judge (remove)" is offered.
  await panel.getByRole('button', { name: /^All classes/ }).click();
  const boxes = panel.getByRole('checkbox', { disabled: false });
  const count = await boxes.count();
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index);
    if (!(await box.getAttribute('aria-label'))?.startsWith('Select all')) await box.click();
  }
  const lines = await capture(ticked, scope);
  if (!lines.some(line => /^Assign judge to \d+ classes$/.test(line))) {
    missed.push(`${ticked} (no Assign button)`);
  }

  await panel.getByRole('button', { name: 'Add another judge' }).click();
  await capture(adding, scope);
  return missed;
}
