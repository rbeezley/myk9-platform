import type { Page } from '@playwright/test';

/**
 * MYK9-2415: the check-in control on a class's entry list, which opens a "Change Status" sheet.
 * The sheet is read and closed; no status is chosen, so nothing is changed or sent.
 */
export const JUDGE_CHECK_IN_SCREEN = 'judge: class entries, check-in status';

type Capture = (screen: string, scope?: string) => Promise<string[]>;

export async function walkJudgeCheckIn(page: Page, capture: Capture): Promise<string[]> {
  await page
    .getByRole('button', { name: /^Check-in: .*Change check-in for /i })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  const lines = await capture(JUDGE_CHECK_IN_SCREEN, '[role="dialog"]');
  await sheet
    .getByRole('button', { name: /^close$/i })
    .first()
    .click();
  await sheet.waitFor({ state: 'hidden' });
  return lines.some(line => /^Change Status$/.test(line))
    ? []
    : [`${JUDGE_CHECK_IN_SCREEN} (Change Status is not on screen)`];
}
