/**
 * A show's entries, dogs and people (MYK9-3866), under the owner's counting rule.
 *
 * `private.show_entered_people()` in Postgres counts people the same way for the "Active users"
 * card; change both together. Dogs marked absent or pulled still count.
 */
const NOT_ENTERED_STATUSES: ReadonlySet<string> = new Set([
  '',
  'no-status',
  'draft',
  'not_accepted',
  'moved',
  'withdrawn',
  'scratched',
  'waitlisted',
  'promotion-expired',
]);

export interface ShowTotalsEntry {
  deleted_at?: unknown;
  entry_status?: string | null;
  dog_id?: string | null;
  handler_id?: string | null;
  dog?: { owner?: { id: string } | null } | null;
}

export interface ShowTotals {
  entries: number;
  dogs: number;
  people: number;
}

export function countShowTotals(rows: readonly ShowTotalsEntry[]): ShowTotals {
  const live = rows.filter(
    row => !row.deleted_at && !NOT_ENTERED_STATUSES.has(row.entry_status ?? '')
  );
  const dogs = new Set<string>();
  const people = new Set<string>();
  for (const row of live) {
    if (row.dog_id) dogs.add(row.dog_id);
    const person = row.handler_id ?? row.dog?.owner?.id;
    if (person) people.add(person);
  }
  return { entries: live.length, dogs: dogs.size, people: people.size };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function formatShowTotals({ entries, dogs, people }: ShowTotals): string {
  return [
    plural(entries, 'entry', 'entries'),
    plural(dogs, 'dog', 'dogs'),
    plural(people, 'person', 'people'),
  ].join(' · ');
}
