/**
 * MYK9-3666: a dog staff entered is no longer waiting for that class. The server creates the entry
 * without looking at the waitlist, so a row left there would hold a place in the line, and an offer
 * made on it would fail against the entry that already exists.
 *
 * Only a row still waiting is removed: one with an offer out has its own entry and payment link.
 */
import { supabase } from '@/lib/supabase';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import { replicatedWaitlistEntriesTable } from '@/services/replication/ReplicatedWaitlistEntriesTable';

/** Returns how many entries could not be checked. The entries are saved, so it never throws. */
export async function leaveWaitlistOnceEntered(
  outcomes: readonly EntrySubmissionOutcome[]
): Promise<number> {
  const results = await Promise.allSettled(
    outcomes
      .filter(({ outcome }) => outcome === 'created')
      .map(async ({ dogId, classId }) => {
        const { data, error } = await supabase
          .from('waitlist_entries')
          .delete()
          .eq('class_id', classId)
          .eq('dog_id', dogId)
          .eq('status', 'waiting')
          .select('id');
        if (error) throw error;
        // The next full sync drops the row if this copy cannot be.
        for (const { id } of data ?? []) {
          await replicatedWaitlistEntriesTable.delete(id).catch(() => undefined);
        }
      })
  );
  const failed = results.filter(result => result.status === 'rejected');
  if (failed.length > 0) console.error('Taking entered dogs off the waitlist failed:', failed);
  return failed.length;
}
