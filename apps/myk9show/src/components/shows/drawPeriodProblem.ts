/** MYK9-3091: the draw period end's own check, shared by the settings field and its tests. */
import {
  DEFAULT_ENTRY_CLOSE_TIME,
  DEFAULT_ENTRY_OPEN_TIME,
} from '@/features/_shared/entryWindowMoment';
import { drawWindowProblem } from '@/features/_shared/drawWindowMinimum';

/** Why the moment cannot be saved, or null. Days and times compare as `YYYY-MM-DD HH:MM` text. */
export function drawPeriodProblem(
  date: string | null,
  time: string | null,
  window: {
    entryOpenDate: string | null;
    entryOpenTime: string | null;
    entryCloseDate: string | null;
    entryCloseTime: string | null;
  }
): string | null {
  if (!date) return null;
  const moment = `${date} ${time ?? DEFAULT_ENTRY_CLOSE_TIME}`;
  if (
    window.entryCloseDate &&
    moment > `${window.entryCloseDate} ${window.entryCloseTime ?? DEFAULT_ENTRY_CLOSE_TIME}`
  ) {
    return 'The draw period cannot end after entries close. Pick that moment or an earlier one.';
  }
  if (
    window.entryOpenDate &&
    moment <= `${window.entryOpenDate} ${window.entryOpenTime ?? DEFAULT_ENTRY_OPEN_TIME}`
  ) {
    return 'The draw period has to end after entries open.';
  }
  // MYK9-3070: AKC and UKC keep entries open at least 7 days before the draw.
  return drawWindowProblem({ ...window, drawCloseDate: date, drawCloseTime: time });
}
