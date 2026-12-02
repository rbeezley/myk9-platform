/**
 * MYK9-2685: the wizard's "Join waitlist". Every selected class is full and takes a wait list,
 * so nothing is entered and nothing is due. The lines go to `join_waitlists`, which files each
 * one through `add_to_waitlist` (the one wait-list path, shared with the cart) in a single
 * transaction: all are filed or none are. No entry form, payment method or fee is involved.
 *
 * A class that has room by now is refused with HINT `waitlist_spot_opened` and a sentence naming
 * it; the HINT is moved onto the error's code so the wizard can tell that refusal apart.
 */
import { supabase, createDatabaseError } from '../supabaseClient';
import { WAITLIST_SPOT_OPENED_CODE } from '@/features/registration/entrySubmitErrorCopy';
import type { EntrySubmissionOutcome } from './writes';

export interface WaitlistJoinLine {
  dogId: string;
  classId: string;
  handlerId?: string | null | undefined;
}

interface RpcWaitlistJoin {
  class_id: string;
  dog_id: string;
  waitlist_entry_id: string;
  waitlist_position: number | null;
}

/** Files every line or none; returns one `waitlisted` outcome per line, in order. */
export async function joinWaitlists(params: {
  exhibitorProfileId: string;
  lines: readonly WaitlistJoinLine[];
}): Promise<EntrySubmissionOutcome[]> {
  const { data, error } = await supabase.rpc(
    'join_waitlists' as never,
    {
      p_exhibitor_id: params.exhibitorProfileId,
      p_lines: params.lines.map(line => ({
        class_id: line.classId,
        dog_id: line.dogId,
        ...(line.handlerId ? { handler_id: line.handlerId } : {}),
      })),
    } as never
  );

  if (error) {
    const refusal =
      error.hint === WAITLIST_SPOT_OPENED_CODE
        ? { ...error, code: WAITLIST_SPOT_OPENED_CODE }
        : error;
    throw createDatabaseError(refusal, 'waitlist_entries', 'rpc_join_waitlists');
  }

  return ((data ?? []) as unknown as RpcWaitlistJoin[]).map(row => ({
    dogId: row.dog_id,
    classId: row.class_id,
    outcome: 'waitlisted',
    entryId: null,
    waitlistEntryId: row.waitlist_entry_id,
    waitlistPosition: row.waitlist_position,
    feeCents: 0,
    capacityOverride: false,
  }));
}
