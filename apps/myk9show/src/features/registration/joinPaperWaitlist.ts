/**
 * MYK9-3666: a class staff put on the waitlist. It goes only through `add_to_waitlist`, never with
 * the entries: `submit_show_entries` turns a request into a payable entry when the class has room
 * by then, and its count of that room differs from the one the secretary was shown.
 *
 * It is a mail-in row, so an offer goes through the secretary, and it needs no owner account (most
 * people added at the desk have none; the server links the owner's account when there is one,
 * MYK9-3667). The server returns the row already there for a repeated
 * call, so saving again never queues the dog twice; a spot someone already holds is said to be theirs.
 *
 * MYK9-3670: that also makes a lost reply safe to ask again. With no answer the second time either,
 * the spot is unconfirmed: it may be saved, so it is never said to be missing.
 */
import {
  ALREADY_ENTERED_DENIAL_REASON,
  ALREADY_WAITLISTED_REASON,
  MOVED_DENIAL_REASON,
  NOT_WAITLISTED_REASON,
  WAITLIST_CLOSED_DENIAL_REASON,
  WAITLIST_FULL_DENIAL_REASON,
  WAITLIST_SECRETARY_ONLY_REASON,
  WAITLIST_UNCONFIRMED_REASON,
} from '@/components/shows/RegistrationWorkflow/entrySubmissionOutcomes';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { ShowEntryInput } from '@/store/entry-store-types';
import { supabase } from '@/lib/supabase';
import { serverRefused } from './staffEntryAttempt';

/** `add_to_waitlist` words these for people but gives them no code of their own. */
function refusalReason(message: string | undefined): string {
  if (message?.startsWith('The waitlist is full')) return WAITLIST_FULL_DENIAL_REASON;
  if (message?.startsWith('The waitlist has closed')) return WAITLIST_CLOSED_DENIAL_REASON;
  if (message?.startsWith('Only show secretaries')) return WAITLIST_SECRETARY_ONLY_REASON;
  if (message?.includes('the dog was moved out of it')) return MOVED_DENIAL_REASON;
  if (message?.includes('the dog is already entered in it')) return ALREADY_ENTERED_DENIAL_REASON;
  return NOT_WAITLISTED_REASON;
}

async function joinPaperWaitlist(entry: ShowEntryInput): Promise<EntrySubmissionOutcome> {
  const { handlerId, handler } = entry.registrationData;
  const line = {
    dogId: entry.dogId,
    classId: entry.classId,
    entryId: null,
    feeCents: 0,
    capacityOverride: false,
  };
  const ask = () =>
    supabase.rpc('add_to_waitlist', {
      p_class_id: entry.classId,
      p_exhibitor_id: null,
      p_dog_id: entry.dogId,
      p_joined_via: 'mail_in',
      ...(handlerId ? { p_handler_id: handlerId } : {}),
      ...(handler ? { p_handler_name: handler } : {}),
    });
  let { data, error } = await ask();
  const lostOnce = !!error && !serverRefused(error);
  if (lostOnce) ({ data, error } = await ask());
  // The rest of the entry is saved; this class is reported as not waitlisted.
  const notWaitlisted = (denialReason: string): EntrySubmissionOutcome => ({
    ...line,
    outcome: 'denied',
    waitlistEntryId: null,
    waitlistPosition: null,
    denialReason,
  });
  if (error || !data) {
    console.error('Joining the waitlist from the desk failed:', error);
    const reason =
      error && serverRefused(error) ? refusalReason(error.message) : WAITLIST_UNCONFIRMED_REASON;
    // After a lost reply only full or closed prove nothing was saved: the server looks for an
    // existing spot before those, but refuses a caller (sign-in, role) before it looks.
    const proven =
      reason === WAITLIST_FULL_DENIAL_REASON || reason === WAITLIST_CLOSED_DENIAL_REASON;
    return notWaitlisted(!lostOnce || proven ? reason : WAITLIST_UNCONFIRMED_REASON);
  }
  // A mail-in row is the desk's, this one or an earlier one. An online row was there before, from
  // someone's own request, and its offer goes to them, not to the secretary.
  if (data.joined_via === 'online') return notWaitlisted(ALREADY_WAITLISTED_REASON);
  return {
    ...line,
    outcome: 'waitlisted',
    waitlistEntryId: data.id,
    waitlistPosition: data.position,
    denialReason: null,
  };
}

export async function joinPaperWaitlists(
  entries: ShowEntryInput[]
): Promise<EntrySubmissionOutcome[]> {
  const outcomes: EntrySubmissionOutcome[] = [];
  // One at a time: each takes the next place in its class's line.
  for (const entry of entries) outcomes.push(await joinPaperWaitlist(entry));
  return outcomes;
}
