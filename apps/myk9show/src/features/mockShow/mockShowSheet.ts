/**
 * The mock show test script, as the app shows it.
 *
 * ONE source for the wording: the stage files and `mockShowScript/intro.ts` hold
 * it as typed data, `docs/operations/mock-show-test-sheet.md` is the same script
 * for clubs, and `mockShowSheet.test.ts` fails if they drift. Edit both together.
 *
 * INTENT: this whole feature (this folder, `MockShowTestPage`, its route and its
 * account-menu item) is temporary. Delete it when the first real show has run.
 */
import { STAGE_1 } from './mockShowScript/stage1';
import { STAGE_2 } from './mockShowScript/stage2';
import { STAGE_3 } from './mockShowScript/stage3';
import type { MockShowStage, MockShowStep, MockShowTask } from './mockShowScript/types';

export type { MockShowStage, MockShowStep, MockShowTask };
export {
  MOCK_SHOW_BEFORE_YOU_START,
  MOCK_SHOW_CLOSING_QUESTIONS,
  MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT,
  MOCK_SHOW_CLUB_REQUEST_STEPS,
  MOCK_SHOW_HOW_IT_WORKS,
  MOCK_SHOW_KEEP_OPEN,
  MOCK_SHOW_NOTE_PROMPTS,
  MOCK_SHOW_RULES,
  MOCK_SHOW_VIDEO,
} from './mockShowScript/intro';

export const MOCK_SHOW_STAGES: readonly MockShowStage[] = [STAGE_1, STAGE_2, STAGE_3];

/** Tasks 1 to 12 in order. */
export const MOCK_SHOW_TASKS: readonly MockShowTask[] = MOCK_SHOW_STAGES.flatMap(
  stage => stage.tasks
);

/** How many of these steps are ticked, and how many there are. */
export function countSteps(
  steps: readonly MockShowStep[],
  ticks: Readonly<Record<string, boolean>>
): { ticked: number; total: number } {
  return { ticked: steps.filter(step => ticks[step.id] === true).length, total: steps.length };
}
