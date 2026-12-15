import type { z } from 'zod';
import { dayOfEntryCloseProblem } from '@/features/dayOfEntry/dayOfEntryRule';
import type { DayOfEntrySettings } from '@/components/shows/useDayOfEntrySettings';
import { changedShowSaveData } from './ShowEditPanel.helpers';
import type { ShowEditFormData } from './ShowEditPanel.types';

const WHY = 'This show takes day-of entries, so entries have to close';

/**
 * MYK9-3065: with day-of entries on, the database refuses a close that is not the first trial
 * day, or is earlier than one hour before it starts (trg_enforce_day_of_entry_close, 22023).
 * Refuse it here with the same rule, before the optimistic local write, so the device never
 * shows a close the server rejected. Off, or not yet read (offline), it passes; the trigger
 * remains the backstop.
 */
export function withDayOfEntryClose(
  schema: z.ZodSchema<ShowEditFormData>,
  settings: Pick<DayOfEntrySettings, 'accepts' | 'trials'> | undefined,
  opened: ShowEditFormData
): z.ZodSchema<ShowEditFormData> {
  if (!settings?.accepts) return schema;
  return (schema as z.ZodType<ShowEditFormData>).superRefine((data, ctx) => {
    // Only a close the save would send can trip the trigger (a trial may have moved since), and
    // the save's own diff decides that, so this guard cannot disagree with it.
    const changed = changedShowSaveData(opened, data);
    if (!('entryCloseDate' in changed) && !('entryCloseTime' in changed)) return;
    const problem = dayOfEntryCloseProblem({
      entryCloseDate: data.entryCloseDate,
      entryCloseTime: data.entryCloseTime,
      trials: settings.trials,
    });
    if (problem === 'close_not_event_day') {
      ctx.addIssue({
        code: 'custom',
        message: `${WHY} on the first trial day. Pick that day, or turn off day-of entries first.`,
        path: ['entryCloseDate'],
      });
    } else if (problem === 'close_too_early') {
      ctx.addIssue({
        code: 'custom',
        message: `${WHY} no earlier than one hour before the first trial starts. Pick a later time, or turn off day-of entries first.`,
        // The Basic Info tab shows and focuses the closing DAY's error; the time has none.
        path: ['entryCloseDate'],
      });
    }
  });
}
