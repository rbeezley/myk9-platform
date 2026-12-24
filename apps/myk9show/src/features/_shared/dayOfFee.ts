/**
 * The day-of-show fee a show PRINTS (MYK9-2644). The rule lives with the show's other public
 * facts in the Deno-safe `showPublicFacts.ts` (MYK9-2635), so the edge functions and the app
 * read one copy.
 */
import { printableDayOfFee } from '../../../../../supabase/functions/_shared/showPublicFacts.ts';

export { printableDayOfFee };

/**
 * The day-of fee a public surface offers an exhibitor (MYK9-3416): the printable fee, and only
 * when the show takes day-of entries. A pre-entry-only show can still hold a stored fee. An
 * unknown setting states nothing.
 */
export function offeredDayOfFee(show: {
  dayOfShowFee?: number | string | null | undefined;
  acceptsDayOfEntries?: boolean | null | undefined;
}): number | null {
  return show.acceptsDayOfEntries === true ? printableDayOfFee(show.dayOfShowFee) : null;
}
