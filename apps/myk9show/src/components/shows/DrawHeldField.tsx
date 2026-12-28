/**
 * DrawHeldField (MYK9-3071): when and where a random-draw show holds its draw.
 *
 * AKC Scent Work s.26: the premium states the draw's date, time and place. Information only: nothing
 * else reads it. Saved with its own button, only its three columns. A time needs a day (the database
 * holds the same rule), and the place is up to 200 characters.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { drawStateKey } from './drawState';
import { waitListSettingsKey, type DrawHeldSettings } from './useWaitListSwitch';
import { useReportUnsavedCard } from '@/components/panels/edit/unsavedCards';

export const DRAW_PLACE_MAX = 200;

/** Why the details cannot be saved, or null. */
export function drawHeldProblem(
  day: string | null,
  time: string | null,
  place: string
): string | null {
  if (time && !day) return 'Enter the day the draw is held, or clear the time.';
  if (place.trim().length > DRAW_PLACE_MAX) {
    return `The place is limited to ${DRAW_PLACE_MAX} characters.`;
  }
  return null;
}

export function DrawHeldField({ showId, stored }: { showId: string; stored: DrawHeldSettings }) {
  const queryClient = useQueryClient();
  const [day, setDay] = useState<string | null>(stored.on);
  const [time, setTime] = useState<string | null>(stored.time);
  const [place, setPlace] = useState(stored.place ?? '');
  const [badDay, setBadDay] = useState(false);
  const [badTime, setBadTime] = useState(false);

  const save = useMutation({
    mutationFn: async (next: { day: string | null; time: string | null; place: string | null }) => {
      const { data: updated, error } = await supabase
        .from('shows')
        .update({
          draw_held_on: next.day,
          draw_held_time: next.day ? next.time : null,
          draw_held_place: next.place,
        })
        .eq('id', showId)
        .select('id');
      if (error) throw error;
      // A permission refusal can come back as success with no row changed.
      if (updated?.length !== 1) throw new Error('The draw details were not saved');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
    },
  });

  const trimmedPlace = place.trim();
  const problem =
    badDay || badTime
      ? 'Enter the whole date and time, or clear the field.'
      : drawHeldProblem(day, time, place);
  const dirty =
    day !== stored.on ||
    (day ? time : null) !== stored.time ||
    trimmedPlace !== (stored.place ?? '');
  const anchor = useReportUnsavedCard(dirty || badDay || badTime, 'Draw details');

  return (
    <div ref={anchor} className="space-y-2">
      <Label htmlFor="draw-held-date">When and where the draw is held</Label>
      <div className="flex flex-wrap gap-3">
        <Input
          id="draw-held-date"
          type="date"
          className="min-h-11 w-auto"
          aria-describedby="draw-held-help"
          aria-invalid={!!problem}
          disabled={save.isPending}
          value={day ?? ''}
          onChange={e => {
            setBadDay(e.target.validity.badInput);
            const next = e.target.value || null;
            setDay(next);
            // Clearing the day clears the time with it, a half-typed time included.
            if (!next && !e.target.validity.badInput) {
              setTime(null);
              setBadTime(false);
            }
          }}
        />
        <Input
          id="draw-held-time"
          type="time"
          className="min-h-11 w-auto"
          aria-label="Draw time"
          aria-describedby="draw-held-help"
          aria-invalid={!!problem}
          disabled={!day || save.isPending}
          value={day ? (time ?? '') : ''}
          onChange={e => {
            setBadTime(e.target.validity.badInput);
            if (!e.target.validity.badInput) setTime(e.target.value || null);
          }}
        />
      </div>
      <Input
        id="draw-held-place"
        className="min-h-11"
        aria-label="Draw place"
        aria-describedby="draw-held-help"
        aria-invalid={!!problem}
        placeholder="Place, for example the club house address"
        maxLength={DRAW_PLACE_MAX + 50}
        disabled={save.isPending}
        value={place}
        onChange={e => setPlace(e.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={!dirty || !!problem || save.isPending}
        onClick={() => save.mutate({ day, time: day ? time : null, place: trimmedPlace || null })}
      >
        {save.isPending ? 'Saving…' : 'Save draw details'}
      </Button>
      <p
        className={problem ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
        id="draw-held-help"
        role={problem ? 'alert' : undefined}
      >
        {problem ??
          "The premium states these. The time is read in the show's time zone. Leave any part blank to leave it out."}
      </p>
      {save.isError && (
        <p className="text-sm text-destructive" role="alert">
          Couldn&apos;t save the draw details. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
