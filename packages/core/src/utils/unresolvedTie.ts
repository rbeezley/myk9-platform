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
  /** Faults at an ordinary show: the ranking score there. */
  faults: number | null | undefined;
  /** Points at nationals: the ranking score there (null or 0 elsewhere). */
  points: number | null | undefined;
  /** Search time in seconds. */
  time: number | null | undefined;
}

/** English ordinal: 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinalPlace(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  const last = n % 10;
  const suffix = last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/** The words for a dog whose ribbon tie still needs its coin flip: "Tied for 1st · coin flip needed". */
export function unresolvedTieLabel(rank: number): string {
  return `Tied for ${ordinalPlace(rank)} · coin flip needed`;
}

/**
 * Two dogs are in one unresolved tie when they ran the same time and share the score the show
 * ranks by: faults at an ordinary show, points at nationals. Callers here do not always know which
 * kind of show it is, so either match joins them; points count only when non-zero, so an ordinary
 * show (no points) never joins on them.
 */
function sameTie(a: TieCandidate, b: TieCandidate): boolean {
  if ((a.time ?? null) !== (b.time ?? null)) return false;
  if ((a.faults ?? null) === (b.faults ?? null) && a.faults != null) return true;
  return a.points != null && a.points !== 0 && a.points === b.points;
}

/**
 * The rank each unresolved-tie dog is tied for (the best placement its tie group holds), keyed by
 * entry id. A dog that is not in an unresolved tie has no entry, so its normal placement shows.
 * A recorded flip drops `unresolved`, which is what brings the decided placements back. Pass every
 * ranked dog of the class, including one pulled after it ran: the server keeps its placement.
 */
export function unresolvedTieRanks(entries: readonly TieCandidate[]): Map<string, number> {
  const tied = entries.filter(e => e.placementTie === 'unresolved');
  const group = tied.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  for (let i = 0; i < tied.length; i++) {
    for (let j = i + 1; j < tied.length; j++) {
      if (sameTie(tied[i]!, tied[j]!)) group[find(j)] = find(i);
    }
  }
  const best = new Map<number, number>();
  tied.forEach((e, i) => {
    if (e.placement == null || e.placement <= 0) return;
    const root = find(i);
    const current = best.get(root);
    if (current === undefined || e.placement < current) best.set(root, e.placement);
  });
  const ranks = new Map<string, number>();
  tied.forEach((e, i) => {
    const rank = best.get(find(i));
    if (rank !== undefined) ranks.set(e.id, rank);
  });
  return ranks;
}
