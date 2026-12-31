/**
 * Which replica changes can change this person's own results for a show (MYK9-3861).
 *
 * The account read is the person's whole entry list, so repeating it on every table emission
 * made each phone re-read it for every dog anyone scored. These signatures hold only what that
 * read's answer for one show depends on; an emission that leaves them alone is not a change.
 */
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable.mapper';
import type { ReplicatedClass } from '@/services/replication/replicatedClassRow';

export interface OwnShowScope {
  showId: string;
  personId: string;
  /** From the account read: it also knows co-owned dogs, and rows the replica does not hold. */
  entryIds: ReadonlySet<string>;
  classIds: ReadonlySet<string>;
  /** Classes the read says an own dog has run in, which the replica may not hold. */
  ranClassIds: ReadonlySet<string>;
}

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

function isOwnEntry(row: ReplicatedEntry, scope: OwnShowScope): boolean {
  return (
    scope.entryIds.has(row.id) ||
    row.handlerId === scope.personId ||
    (row.dogOwnerId ?? row.dog_owner_id) === scope.personId
  );
}

/** Every entry id in the show (so an added or removed entry counts) and the own rows whole. */
export function ownEntriesSignature(rows: readonly ReplicatedEntry[], scope: OwnShowScope): string {
  const inShow = rows.filter(row => row.showId === scope.showId).sort(byId);
  return JSON.stringify([inShow.map(row => row.id), inShow.filter(row => isOwnEntry(row, scope))]);
}

/** The own classes' release, sign-off and status; their dog count once an own dog has run. */
export function ownClassesSignature(
  rows: readonly ReplicatedClass[],
  entries: readonly ReplicatedEntry[],
  scope: OwnShowScope
): string {
  const ran = new Set(scope.ranClassIds);
  const classIds = new Set(scope.classIds);
  for (const entry of entries) {
    if (entry.showId !== scope.showId || !entry.classId || !isOwnEntry(entry, scope)) continue;
    classIds.add(entry.classId);
    if (entry.isScored || entry.isFinished) ran.add(entry.classId);
  }
  return JSON.stringify(
    rows
      .filter(row => classIds.has(row.id))
      .sort(byId)
      .map(row => [
        row.id,
        row.classStatus,
        row.isScoringFinalized,
        row.isResultsReviewed,
        row.resultsReleasedAt ?? row.results_released_at,
        row.judgeSignedOffAt,
        row.visibilityPreset,
        ran.has(row.id) ? row.scoredCount : null,
      ])
  );
}
