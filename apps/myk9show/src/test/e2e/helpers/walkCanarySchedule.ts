import { expect, type Locator, type Page } from '@playwright/test';

export interface ShowJudgeRow {
  assignment_id: string;
  class_id: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string;
}

/** The app's rule (judgeNamesByClass.ts): confirmed, per class, lowest assignment id. */
export function confirmedJudgeNames(rows: readonly ShowJudgeRow[]): Map<string, string> {
  const byClass = new Map<string, { id: string; name: string }>();
  for (const row of rows) {
    if (row.status !== 'confirmed' || !row.class_id) continue;
    const name = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
    if (!name) continue;
    const held = byClass.get(row.class_id);
    if (!held || row.assignment_id < held.id) {
      byClass.set(row.class_id, { id: row.assignment_id, name });
    }
  }
  return new Map([...byClass].map(([classId, judge]) => [classId, judge.name]));
}

/**
 * The view the exhibitor lands on: one day and trial, which names a judge on the
 * trial line, the element card or the class row, whichever is widest. Returns how
 * many judged classes that view holds.
 */
export async function expectJudgesOnOpeningView(
  schedule: Locator,
  judges: ReadonlyMap<string, string>
): Promise<number> {
  await expect(schedule.locator('a[data-class-id]').first()).toBeAttached({ timeout: 30000 });
  let checked = 0;
  for (const [classId, judgeName] of judges) {
    const row = schedule.locator(`a[data-class-id="${classId}"]`);
    if ((await row.count()) === 0) continue;
    const trialLine = schedule.locator('p').filter({ hasText: /, all classes$/ });
    await expect
      .poll(
        async () => {
          // Read the card heading from the row's own card, in the page.
          const near = await row.evaluateAll(links =>
            links.flatMap(link => [
              link.textContent,
              link.closest('details')?.querySelector('summary')?.textContent,
            ])
          );
          return [...near, ...(await trialLine.allTextContents())].join(' | ');
        },
        { message: `the opening schedule must name ${judgeName} for class ${classId}` }
      )
      .toContain(`Judge ${judgeName}`);
    checked += 1;
  }
  return checked;
}

/**
 * The schedule's search spans every day and trial, finds a class by its judge,
 * and names that judge on every match.
 */
export async function expectJudgesInSearch(page: Page, judges: ReadonlyMap<string, string>) {
  const search = page.getByPlaceholder(/^Search \d+ class(es)? or a judge$/);
  // One search per judge: a large show has many classes and few judges.
  for (const judgeName of new Set(judges.values())) {
    await search.fill(judgeName);
    for (const [classId, name] of judges) {
      if (name !== judgeName) continue;
      const row = page.locator(`a[data-class-id="${classId}"]`);
      await expect(
        row,
        `class ${classId} has a confirmed judge, ${judgeName}; searching the schedule for them must list it`
      ).toBeVisible({ timeout: 30000 });
      await expect(row, `class ${classId}'s row must name its judge`).toContainText(
        `Judge ${judgeName}`
      );
    }
  }
}
