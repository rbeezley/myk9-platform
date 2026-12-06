/**
 * MYK9-2803: while a ribbon tie has no recorded coin flip, the server's placements inside the tie
 * are only an arbitrary stable order (entry id), so no screen may show them as decided 1st/2nd.
 * One helper owns the words and the grouping so Show Desk and Ringside read the same.
 */

/** One dog of a class, as far as the tie wording needs it. */
export interface TieCandidate {
  id: string;
  /** The server-stored placement (arbitrary within an unresolved tie). */
  placement: number | null | undefined;
  /** The entry's `placement_tie`; only `'unresolved'` owes a coin flip. */
  placementTie: string | null | undefined;
  /** Equal for dogs that finished identically (score and time), so separate ties stay separate. */
  scoreKey: string;
}

/** English ordinal: 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinalPlace(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** The words for a dog whose ribbon tie still needs its coin flip: "Tied for 1st · coin flip needed". */
export function unresolvedTieLabel(rank: number): string {
  return `Tied for ${ordinalPlace(rank)} · coin flip needed`;
}

/**
 * The rank each unresolved-tie dog is tied for (the best placement its tie group holds), keyed by
 * entry id. A dog that is not in an unresolved tie has no entry, so its normal placement shows.
 * A recorded flip drops `unresolved`, which is what brings the decided placements back.
 */
export function unresolvedTieRanks(entries: readonly TieCandidate[]): Map<string, number> {
  const best = new Map<string, number>();
  const tied = entries.filter(e => e.placementTie === 'unresolved');
  for (const e of tied) {
    if (e.placement == null || e.placement <= 0) continue;
    const current = best.get(e.scoreKey);
    if (current === undefined || e.placement < current) best.set(e.scoreKey, e.placement);
  }
  const ranks = new Map<string, number>();
  for (const e of tied) {
    const rank = best.get(e.scoreKey);
    if (rank !== undefined) ranks.set(e.id, rank);
  }
  return ranks;
}
