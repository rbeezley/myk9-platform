/**
 * MYK9-2803: while a ribbon tie has no recorded coin flip, the server's placements inside the tie
 * are only an arbitrary stable order (entry id), so no screen may show them as decided 1st/2nd.
 * The words live here so Show Desk and Ringside read the same. They carry no place number on
 * purpose: naming the place needs the tie grouped by the show's ranking mode, and a wrong number
 * is worse than none.
 */

/** What a dog in an unresolved ribbon tie shows in place of its placement. */
export const UNRESOLVED_TIE_LABEL = 'Tied · coin flip needed';

/** True while the dog's ribbon tie has no recorded coin flip (`placement_tie`). */
export function isUnresolvedTie(placementTie: string | null | undefined): boolean {
  return placementTie === 'unresolved';
}
