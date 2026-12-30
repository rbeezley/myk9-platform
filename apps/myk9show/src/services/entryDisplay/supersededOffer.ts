/**
 * A wait-list offer that ran out (`promotion-expired`) stays in the secretary's review lane until
 * the dog is entered in the class again. From then on it is history: it is not counted or listed as
 * awaiting review, and accepting it would break the one-entry-per-class index (MYK9-3791).
 *
 * The row and its status are untouched; reads only mark it.
 */

interface OfferRow {
  id: string;
  dog_id?: string | null | undefined;
  class_id?: string | null | undefined;
  entry_status?: string | null | undefined;
  created_at?: string | null | undefined;
  deleted_at?: string | null | undefined;
}

export type OfferRows = readonly OfferRow[];

/** The statuses `entries_dog_class_unique_idx` exempts: none of them holds the dog's class. */
const ENDED_STATUSES: ReadonlySet<string> = new Set([
  'withdrawn',
  'scratched',
  'promotion-expired',
  'not_accepted',
]);

const pairOf = (row: OfferRow) =>
  row.dog_id && row.class_id ? `${row.dog_id}|${row.class_id}` : null;

const createdMs = (row: OfferRow) => Date.parse(row.created_at ?? '');

/** The dogs with an expired offer in `rows`, for a caller that has to read the other entries. */
export function expiredOfferDogIds(
  rows: readonly { entry_status?: unknown; dog_id?: string | null | undefined }[]
): string[] {
  return [
    ...new Set(
      rows.flatMap(row =>
        row.entry_status === 'promotion-expired' && row.dog_id ? [row.dog_id] : []
      )
    ),
  ];
}

/** Another row replaced `offer`: it holds the class now, or was made after the offer. */
function replaces(other: OfferRow, offer: OfferRow): boolean {
  if (other.id === offer.id || other.deleted_at) return false;
  if (!ENDED_STATUSES.has(other.entry_status ?? '')) return true;
  return createdMs(other) > createdMs(offer);
}

/**
 * `rows` with `superseded_offer: true` on each expired offer that another row replaced. `siblings`
 * is where replacements are looked for, for a caller whose `rows` are already filtered.
 */
export function markSupersededOffers<T extends OfferRow>(
  rows: readonly T[],
  siblings: readonly OfferRow[] = rows
): (T & { superseded_offer?: true })[] {
  const byPair = new Map<string, OfferRow[]>();
  for (const row of siblings) {
    const pair = pairOf(row);
    if (!pair) continue;
    const group = byPair.get(pair);
    if (group) group.push(row);
    else byPair.set(pair, [row]);
  }
  return rows.map(row => {
    if (row.entry_status !== 'promotion-expired') return row;
    const pair = pairOf(row);
    const superseded = pair && byPair.get(pair)?.some(other => replaces(other, row));
    return superseded ? { ...row, superseded_offer: true as const } : row;
  });
}
