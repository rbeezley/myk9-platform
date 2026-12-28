/**
 * DrawPeriodField (MYK9-3091): when a random-draw show's draw period ends.
 *
 * Exhibitors can enter the draw until this moment; from then on the secretary can run the draw, even
 * while entries are still open, and entries after the draw are first received until entries close.
 * Blank means the draw period ends when entries close. The server holds it to the entry close
 * (private.show_draw_closes_at), so a later moment never stretches the draw; the field refuses one.
 * Saved with its own button once both parts are entered (Codex PR 5303 r11: saving on blur cut into
 * keyboard entry of the time), and only its two columns.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { drawWindowRefusalMessage } from '@/features/_shared/drawWindowMinimum';
import { DEFAULT_ENTRY_CLOSE_TIME } from '@/features/_shared/entryWindowMoment';
import { waitListSettingsKey, type DrawPeriodSettings } from './useWaitListSwitch';
import { drawPeriodProblem } from './drawPeriodProblem';
import { drawStateKey, readDrawState } from './drawState';
import { useReportUnsavedCard } from '@/components/panels/edit/unsavedCards';

export function DrawPeriodField({
  showId,
  stored,
  entryCloseDate,
  entryCloseTime,
}: {
  showId: string;
  stored: DrawPeriodSettings;
  entryCloseDate: string | null;
  entryCloseTime: string | null;
}) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState<string | null>(stored.closeDate);
  const [time, setTime] = useState<string | null>(stored.closeTime);
  const [badInput, setBadInput] = useState(false);
  const [badTime, setBadTime] = useState(false);

  // Once the draw has run its period end is a record (the server refuses a change, Codex PR 5303 r1). The
  // same read as the Run the draw panel's, so running the draw on this page locks the field at once (r2).
  // Unknown (loading or a failed read) also keeps the inputs shut; the server is the final guard.
  const drawState = useQuery({
    queryKey: drawStateKey(showId),
    queryFn: () => readDrawState(showId),
  });
  const drawRan = drawState.data ? drawState.data.run !== null : undefined;
  const locked = drawRan !== false;

  const save = useMutation({
    mutationFn: async (next: { date: string | null; time: string | null }) => {
      const { data: updated, error } = await supabase
        .from('shows')
        .update({ draw_close_date: next.date, draw_close_time: next.date ? next.time : null })
        .eq('id', showId)
        .select('id');
      if (error) throw error;
      // A permission refusal can come back as success with no row changed.
      if (updated?.length !== 1) throw new Error('The draw period end was not saved');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
    },
  });
  const saveRefusedAfterDraw = (save.error as { code?: string } | null)?.code === '55000';

  const problem = badInput
    ? 'Enter the whole date, or clear the field.'
    : badTime
      ? 'Enter the whole time.'
      : drawPeriodProblem(date, time, {
          entryOpenDate: stored.entryOpenDate,
          entryOpenTime: stored.entryOpenTime,
          entryCloseDate,
          entryCloseTime,
        });

  const shownTime = date ? (time ?? DEFAULT_ENTRY_CLOSE_TIME) : null;
  const dirty = date !== stored.closeDate || shownTime !== stored.closeTime;

  const anchor = useReportUnsavedCard(dirty || badInput || badTime, 'Draw period');

  const commit = (nextDate: string | null, nextTime: string | null) => {
    // A half-typed date or time reads as empty with badInput and is never saved (Codex r5-r8).
    if (badInput) return;
    if (nextDate && badTime) return;
    const saveTime = nextDate ? (nextTime ?? DEFAULT_ENTRY_CLOSE_TIME) : null;
    if (
      drawPeriodProblem(nextDate, saveTime, {
        entryOpenDate: stored.entryOpenDate,
        entryOpenTime: stored.entryOpenTime,
        entryCloseDate,
        entryCloseTime,
      })
    ) {
      return;
    }
    if (nextDate === stored.closeDate && saveTime === stored.closeTime) return;
    save.mutate({ date: nextDate, time: saveTime });
  };

  return (
    <div ref={anchor} className="space-y-1">
      <Label htmlFor="draw-close-date">Draw period ends</Label>
      <div className="flex flex-wrap gap-3">
        <Input
          id="draw-close-date"
          type="date"
          className="min-h-11 w-auto"
          aria-describedby="draw-close-help"
          aria-invalid={!!problem}
          min={stored.entryOpenDate ?? undefined}
          max={entryCloseDate ?? undefined}
          disabled={locked || save.isPending}
          value={date ?? ''}
          onChange={e => {
            // A half-typed date reads as empty with badInput: that is not a wish to clear it.
            setBadInput(e.target.validity.badInput);
            const next = e.target.value || null;
            setDate(next);
            // Clearing the date clears the time with it, half-typed edit included (Codex r8).
            if (!next && !e.target.validity.badInput) {
              setBadTime(false);
              setTime(null);
            }
            if (next && !time) setTime(DEFAULT_ENTRY_CLOSE_TIME);
          }}
        />
        <Input
          id="draw-close-time"
          type="time"
          className="min-h-11 w-auto"
          aria-label="Draw period ending time"
          disabled={locked || !date || save.isPending}
          value={date ? (time ?? DEFAULT_ENTRY_CLOSE_TIME) : ''}
          onChange={e => {
            // A half-typed time reads as empty with badInput: that is not the default closing time.
            setBadTime(e.target.validity.badInput);
            if (!e.target.validity.badInput) setTime(e.target.value || DEFAULT_ENTRY_CLOSE_TIME);
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={locked || !dirty || !!problem || save.isPending}
          onClick={() => commit(date, time)}
        >
          {save.isPending ? 'Saving…' : 'Save draw period end'}
        </Button>
      </div>
      <p
        className={problem ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
        id="draw-close-help"
        role={problem ? 'alert' : undefined}
      >
        {problem ??
          (drawRan === true
            ? 'The draw has run, so its draw period end is kept as it was.'
            : date
              ? "Exhibitors can enter the draw until this moment, in the show's time zone. Then you can run the draw, even before entries close. Entries after the draw are taken in the order received until entries close. The premium states it."
              : 'Blank means the draw period ends when entries close. Set an earlier moment to run the draw before entries close. The premium states it.')}
      </p>
      {save.isError && (
        <p className="text-sm text-destructive" role="alert">
          {saveRefusedAfterDraw
            ? 'The draw has run, so its draw period end can no longer change.'
            : (drawWindowRefusalMessage(save.error) ??
              "Couldn't save the draw period end. Check your connection and try again.")}
        </p>
      )}
    </div>
  );
}
