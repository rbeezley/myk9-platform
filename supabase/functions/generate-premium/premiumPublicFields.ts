import {
  showPublicFacts,
  type ShowPublicFactsClub,
  type ShowPublicFactsShow,
} from '../_shared/showPublicFacts.ts';

/**
 * The club name and venue a generated premium carries (MYK9-2635), by the rule the public page
 * and the emails use. Null for a fact the show does not have: the app's premium facts print the
 * shared fallback, and the premium requirements see the fact as missing.
 */
export function premiumPublicFields(
  show: ShowPublicFactsShow | null | undefined,
  club: ShowPublicFactsClub | null | undefined
): { venue: string | null; clubName: string | null } {
  const facts = showPublicFacts(show, club);
  return {
    venue: facts.venueKnown ? facts.venueOneLine : null,
    clubName: facts.clubKnown ? facts.clubName : null,
  };
}
