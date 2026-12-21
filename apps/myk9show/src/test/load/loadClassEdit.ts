import type { Page } from '@playwright/test';

/**
 * The secretary's class edit: one real Set Max Time through Class Options (MYK9-3343). The
 * write goes through `ringside_update_class` exactly as a show-day edit does and lands on a
 * class row the scorers are updating, so it contends on the row's version without touching
 * a field scoring derives.
 *
 * Not the class status. Status is derived on the server as dogs are scored, so two review
 * rounds (PR 5603) found the edit racing scoring on the same field: a permanent conflict, or
 * a 40001 followed by a silent no-op. Max Time is not a field scoring writes.
 *
 * Not the scored ring's own class either: the first ring of a show is Container Advanced, whose
 * AKC time the rulebook fixes, so Set Max Time is read-only there (verified on the isolated
 * stack). `classEditRingIndex` names a judge-set class instead.
 *
 * The edit never asserts the value the dialog shows afterwards, because the class row also
 * moves under the scorers.
 */

/** The label of the pick to choose: the highest one, unless that is already the class's time. */
export function pickDifferentMaxTime(picks: readonly string[], current: string): string {
  const last = picks[picks.length - 1];
  const first = picks[0];
  if (last === undefined || first === undefined) {
    throw new Error('Set Max Time offered no quick picks, so the class time is fixed.');
  }
  return last !== current ? last : first;
}

/**
 * Which ring of each show holds the judge-set class the secretary edits: show 0's second class
 * (Exterior Excellent, 3:00 to 5:00) and the Exterior Advanced class of each generated show
 * (2:00 to 4:00, set to 3:00). The seed contract test pins the generated shows' layout.
 */
const CLASS_EDIT_RING_INDEX_BY_SHOW: readonly number[] = [1, 2, 2, 2];

export function classEditRingIndex(showIndex: number): number {
  const ringIndex = CLASS_EDIT_RING_INDEX_BY_SHOW[showIndex];
  if (ringIndex === undefined) {
    throw new Error(`No class-edit ring is defined for load show ${showIndex}.`);
  }
  return ringIndex;
}

async function openMaxTimeDialog(page: Page): Promise<string> {
  await page
    .getByRole('button', { name: /Ringside menu/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /Class Options/ })
    .first()
    .click();
  const tile = page
    .getByRole('dialog')
    .getByRole('button', { name: /^Set Max Time/ })
    .first();
  await tile.waitFor({ state: 'visible', timeout: 20_000 });
  const tileText = await tile.innerText();
  const current = /(\d+:\d{2})/.exec(tileText)?.[1] ?? '';
  await tile.click();
  return current;
}

/** Opens Set Max Time, picks a different time, saves, and closes the menus. */
export async function runClassMaxTimeEdit(page: Page): Promise<void> {
  const current = await openMaxTimeDialog(page);
  const dialog = page.getByRole('dialog');
  const picks = dialog.getByRole('group', { name: /Quick max times/ }).getByRole('button');
  await picks.first().waitFor({ state: 'visible', timeout: 20_000 });
  const labels = (await picks.allInnerTexts()).map(label => label.trim());
  await dialog
    .getByRole('button', { name: pickDifferentMaxTime(labels, current), exact: true })
    .click();
  const save = dialog.getByRole('button', { name: 'Save' });
  await save.click();
  await save.waitFor({ state: 'hidden', timeout: 20_000 });
  // Close whatever is stacked (Class Options, and the ringside menu under it) so the next
  // visit starts from the page itself.
  for (let attempt = 0; attempt < 4 && (await page.getByRole('dialog').count()) > 0; attempt++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if ((await page.getByRole('dialog').count()) > 0) {
    throw new Error('A dialog stayed open after the class max time edit.');
  }
}
