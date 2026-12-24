/**
 * The order of a show's trials in confirmation and reminder emails: by day, then as the app
 * numbers same-day trials (`computeDayTrialNumber`, which Deno cannot import):
 * distinct explicit numbers when every trial of the day has one, otherwise start time,
 * `display_order`, then `created_at`. `trialOrder.test.ts` holds the two together.
 */
import { storedStartMinutes } from '../generate-premium/liveTrials.ts';

export interface OrderedTrial {
  id: string;
  date: string | null;
  name?: string | null;
  trial_number: string | null;
  planned_start_time?: string | null;
  actual_start_time?: string | null;
  display_order?: number | null;
  created_at?: string | null;
}

/** A typed "Trial Number" (1 to 20), not a name or an event number. */
function explicitNumber(stored: string | null): number | null {
  const raw = stored?.trim() ?? '';
  const value = /^\d+$/.test(raw) ? Number(raw) : 0;
  return value >= 1 && value <= 20 ? value : null;
}

function startMinutes(trial: OrderedTrial): number {
  return (
    storedStartMinutes(trial.planned_start_time) ??
    storedStartMinutes(trial.actual_start_time) ??
    Number.MAX_SAFE_INTEGER
  );
}

/** Numeric-aware, so "Trial 2" comes before "Trial 10". */
export function compareText(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', 'en-US', { numeric: true });
}

/** Trial id → its position in the show. */
export function trialOrder(trials: readonly OrderedTrial[]): Map<string, number> {
  const days = new Map<string, OrderedTrial[]>();
  for (const trial of trials) {
    const day = trial.date ?? '';
    days.set(day, [...(days.get(day) ?? []), trial]);
  }
  const ordered = [...days.keys()].sort().flatMap(day => {
    const sameDay = days.get(day) ?? [];
    const numbers = sameDay.map(trial => explicitNumber(trial.trial_number));
    const numbered = !numbers.includes(null) && new Set(numbers).size === sameDay.length;
    return [...sameDay].sort((a, b) =>
      numbered
        ? Number(a.trial_number) - Number(b.trial_number)
        : startMinutes(a) - startMinutes(b) ||
          (a.display_order ?? 0) - (b.display_order ?? 0) ||
          (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
          // Nothing else tells them apart ("Trial 2", "Trial 3" made together).
          compareText(a.name ?? a.trial_number, b.name ?? b.trial_number) ||
          compareText(a.id, b.id)
    );
  });
  return new Map(ordered.map((trial, position) => [trial.id, position]));
}
