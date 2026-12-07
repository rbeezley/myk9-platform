/**
 * The day-of-show fee a show PRINTS (MYK9-2644). The rule lives with the show's other public
 * facts in the Deno-safe `showPublicFacts.ts` (MYK9-2635), so the edge functions and the app
 * read one copy.
 */
export { printableDayOfFee } from '../../../../../supabase/functions/_shared/showPublicFacts.ts';
