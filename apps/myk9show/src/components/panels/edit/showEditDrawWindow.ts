import type { z } from 'zod';
import { drawWindowProblem } from '@/features/_shared/drawWindowMinimum';
import type { DrawPeriodSettings, EntryMethod } from '@/components/shows/useWaitListSwitch';
import type { ShowEditFormData } from './ShowEditPanel.types';

interface DrawWindowSettings {
  entryMethod: EntryMethod;
  drawPeriod: Pick<DrawPeriodSettings, 'closeDate' | 'closeTime'>;
  /** The draw has run: the window is a record and the database no longer checks it. */
  drawRan?: boolean;
}

/**
 * MYK9-3070: a random-draw show keeps entries open at least 7 days before the draw, and the database
 * refuses a save that does not (trigger enforce_draw_window_minimum, 22023). Refuse it here with the
 * same rule, before the optimistic local write, so the device never shows a window the server
 * rejected. Not a draw show, or not read yet (offline), it passes; the trigger remains the backstop.
 * The refusal sits on the field the secretary just changed: the opening day when it moved, else the
 * closing day (the Basic Info tab shows and focuses those).
 */
export function withDrawWindowMinimum(
  schema: z.ZodSchema<ShowEditFormData>,
  settings: DrawWindowSettings | undefined,
  opened: ShowEditFormData
): z.ZodSchema<ShowEditFormData> {
  if (settings?.entryMethod !== 'random_draw' || settings.drawRan) return schema;
  return (schema as z.ZodType<ShowEditFormData>).superRefine((data, ctx) => {
    const fields = (form: ShowEditFormData) => ({
      entryOpenDate: form.entryOpenDate,
      entryOpenTime: form.entryOpenTime,
      entryCloseDate: form.entryCloseDate,
      entryCloseTime: form.entryCloseTime,
      drawCloseDate: settings.drawPeriod.closeDate,
      drawCloseTime: settings.drawPeriod.closeTime,
    });
    const now = fields(data);
    const before = fields(opened);
    const changed = (Object.keys(now) as (keyof typeof now)[]).some(
      key => now[key] !== before[key]
    );
    // A window that was already short when the panel opened is not this save's doing.
    if (!changed) return;
    const message = drawWindowProblem(now);
    if (!message) return;
    const openMoved =
      now.entryOpenDate !== before.entryOpenDate || now.entryOpenTime !== before.entryOpenTime;
    ctx.addIssue({
      code: 'custom',
      message,
      path: [openMoved ? 'entryOpenDate' : 'entryCloseDate'],
    });
  });
}
