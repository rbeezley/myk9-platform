import type { SupabaseClient } from '@supabase/supabase-js';
import { must, ok } from './waitlistJourneyFixture';

/**
 * Service-role staging for `reviewEntriesCard.spec.ts` (MYK9-2843). Local database only: the spec
 * builds its admin client with `waitlistAdmin()`, which refuses any Supabase host that is not on
 * this machine.
 *
 * The dashboard card answers the OLDEST waiting form, so the spec decides which form that is by
 * choosing which of the seed's forms wait. Both forms are in the Heartland show (`seed-demo.sql`):
 *  - the PAID form (`...070`, card-paid Stripe order) holds the pending entries 053, 054 and 057;
 *  - the UNPAID form (`...071`, owes $60, nothing received) holds Cooper's 058 and 069, which the
 *    seed leaves confirmed.
 */
const SEEDED_WAITING = [
  'dededede-0000-0000-0000-000000000053',
  'dededede-0000-0000-0000-000000000054',
  'dededede-0000-0000-0000-000000000057',
] as const;
const SEEDED_CONFIRMED = [
  'dededede-0000-0000-0000-000000000058',
  'dededede-0000-0000-0000-000000000069',
] as const;

export const PAID_FORM_ENTRIES = SEEDED_WAITING;
export const UNPAID_FORM_ENTRIES = SEEDED_CONFIRMED;

/** The database value of "waiting for review" (`EntryStatus.PENDING`). */
export const WAITING = 'submitted';
const CONFIRMED = 'confirmed';

/** Makes exactly `waiting` the entries awaiting review among the forms this spec moves. */
export async function stageWaiting(
  admin: SupabaseClient,
  waiting: readonly string[]
): Promise<void> {
  for (const id of [...SEEDED_WAITING, ...SEEDED_CONFIRMED]) {
    await ok(
      `stage ${id}`,
      admin
        .from('entries')
        .update({ entry_status: waiting.includes(id) ? WAITING : CONFIRMED })
        .eq('id', id)
    );
  }
}

/** Puts the seed's own statuses back: later specs in the same serial pass read this show. */
export async function restoreSeededStatuses(admin: SupabaseClient): Promise<void> {
  await stageWaiting(admin, SEEDED_WAITING);
}

export async function statusesOf(admin: SupabaseClient, ids: readonly string[]): Promise<string[]> {
  const rows = await must(
    'read entry statuses',
    admin
      .from('entries')
      .select('id, entry_status')
      .in('id', [...ids])
  );
  return ids.map(id => (rows.find(row => row.id === id)?.entry_status as string) ?? 'missing');
}
