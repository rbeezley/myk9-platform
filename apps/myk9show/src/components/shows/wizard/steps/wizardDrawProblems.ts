/**
 * MYK9-3270: what is wrong with a new random-draw show's draw settings, read from the wizard's own
 * state. The same checks Edit show > Waitlist & draw runs (drawPeriodProblem, drawWindowProblem), so
 * the wizard and that tab never disagree about a window.
 */
import { drawWindowProblem } from '@/features/_shared/drawWindowMinimum';
import { entryPickDay } from '@/features/_shared/entryWindowPick';
import { drawPeriodProblem } from '@/components/shows/drawPeriodProblem';
import type { WizardEntryAcceptance } from '@/store/wizardStore.entryAcceptance';

interface EntryWindowDays {
  entryOpenDate: string;
  entryOpenTime?: string | undefined;
  entryCloseDate: string;
  entryCloseTime?: string | undefined;
}

/** Why the draw period end cannot be saved (before open, after close, under 7 days), or null. */
export function wizardDrawPeriodProblem(
  choice: WizardEntryAcceptance,
  show: EntryWindowDays
): string | null {
  if (choice.entryMethod !== 'random_draw') return null;
  return drawPeriodProblem(choice.drawCloseDate ?? null, choice.drawCloseTime ?? null, {
    entryOpenDate: entryPickDay(show.entryOpenDate),
    entryOpenTime: show.entryOpenTime ?? null,
    entryCloseDate: entryPickDay(show.entryCloseDate),
    entryCloseTime: show.entryCloseTime ?? null,
  });
}

/**
 * Review's flag: a random draw whose entries are open under 7 days (the publish blocker
 * draw_window_too_short, and the database refusal that would drop the choice). Null when the show
 * is not a random draw or the window cannot be measured yet.
 */
export function wizardDrawWindowProblem(
  choice: WizardEntryAcceptance | undefined,
  show: EntryWindowDays
): string | null {
  if (choice?.entryMethod !== 'random_draw') return null;
  return drawWindowProblem({
    entryOpenDate: show.entryOpenDate,
    entryOpenTime: show.entryOpenTime,
    entryCloseDate: show.entryCloseDate,
    entryCloseTime: show.entryCloseTime,
    drawCloseDate: choice.drawCloseDate,
    drawCloseTime: choice.drawCloseTime,
  });
}
