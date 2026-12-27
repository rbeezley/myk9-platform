/**
 * MYK9-3666: the waitlist for a dog whose owner has no myK9Show account.
 *
 * `submit_show_entries` queues a dog under the owner's account and refuses a full class when there
 * is none, which is every person a secretary has just added. `add_to_waitlist` takes the same dog as
 * a mail-in row, and the offer then goes through the secretary. It returns the row already there for
 * a repeated call, so saving again never queues the dog twice.
 */
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { ShowEntryInput } from '@/store/entry-store-types';
import { supabase } from '@/lib/supabase';

const lineKey = (line: { dogId: string; classId: string }) => `${line.dogId}:${line.classId}`;

async function joinPaperWaitlist(
  outcome: EntrySubmissionOutcome,
  entry: ShowEntryInput
): Promise<EntrySubmissionOutcome> {
  const { handlerId, handler } = entry.registrationData;
  const { data, error } = await supabase.rpc('add_to_waitlist', {
    p_class_id: outcome.classId,
    p_exhibitor_id: null,
    p_dog_id: outcome.dogId,
    p_joined_via: 'mail_in',
    ...(handlerId ? { p_handler_id: handlerId } : {}),
    ...(handler ? { p_handler_name: handler } : {}),
  });
  if (error || !data) {
    // The rest of the entry is saved; this class stays reported as not entered.
    console.error('Joining the waitlist for an owner with no account failed:', error);
    return outcome;
  }
  return {
    ...outcome,
    outcome: 'waitlisted',
    waitlistEntryId: data.id,
    waitlistPosition: data.position,
  };
}

/** Queues the lines staff put on the waitlist that the submission could only refuse. */
export async function joinPaperWaitlists(
  outcomes: EntrySubmissionOutcome[],
  entries: ShowEntryInput[]
): Promise<EntrySubmissionOutcome[]> {
  const chosen = new Map(
    entries.filter(entry => entry.joinWaitlist).map(entry => [lineKey(entry), entry])
  );
  const settled: EntrySubmissionOutcome[] = [];
  // One at a time: each takes the next place in its class's line.
  for (const outcome of outcomes) {
    const entry = chosen.get(lineKey(outcome));
    const refusedForNoAccount = outcome.outcome === 'denied' && !outcome.denialReason;
    settled.push(entry && refusedForNoAccount ? await joinPaperWaitlist(outcome, entry) : outcome);
  }
  return settled;
}
