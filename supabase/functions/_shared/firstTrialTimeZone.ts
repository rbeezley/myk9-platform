// MYK9-2678: generate-premium deploys from supabase/functions, which cannot import the apps tree,
// so it picks the show's time zone here. The zone itself is validated and defaulted by the one
// shared rule (`selectTrialTimeZone`); this adds only the first-trial ordering, the same as
// `submit_show_entries`: `ORDER BY t.date NULLS LAST, t.id LIMIT 1`.
import { selectTrialTimeZone } from './registrySelectors.ts';

/** The trial columns the rule reads. Embed as `trials(id, date, timezone)`. */
export interface ShowTrialZoneRow {
  id: string;
  date: string | null;
  timezone: string | null;
}

/** The show's zone from its trials: the first by date (undated last), then id. */
export function showTimeZoneFromTrials(
  trials: readonly ShowTrialZoneRow[] | null | undefined
): string {
  const [first] = [...(trials ?? [])].sort((a, b) => {
    if (a.date !== b.date) {
      if (a.date == null) return 1;
      if (b.date == null) return -1;
      return a.date < b.date ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return selectTrialTimeZone(first?.timezone).timeZone;
}
