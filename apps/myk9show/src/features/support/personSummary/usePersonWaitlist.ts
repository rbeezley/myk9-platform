/**
 * MYK9-2399: the person's open waitlist places, for the support summary. A place is theirs when
 * they handle it, it is on their dog, or they joined it from their exhibitor profile; a mailed
 * draw entry a secretary keyed has no profile behind it (MYK9-3072), so the dog and handler
 * matter. Rows are read and mapped exactly as My Shows reads the exhibitor's own (same select,
 * same mapper), through the site admin's own row access; nothing here writes.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import {
  WAITLIST_ENTRY_SELECT,
  mapWaitlistEntry,
  type WaitlistEntryRow,
} from '@/hooks/queries/useMyWaitlistEntries';
import { formatOfferDeadline } from '@/lib/format/offerDeadline';
import { getOfferDisplayState } from '@/pages/MyEntriesPage/modules/waitlistOfferState';
import type { WaitListEntry } from '@/types/waitlist-types';
import { FRESH, fetchPersonAuthUserId, summaryKey } from './usePersonSummary';

/** Open places are few; past this many the section says it shows the first ones. */
export const WAITLIST_CAP = 50;
const CHECKING_POLL_MS = 30_000;

/** 30 seconds while any offer's time has passed and the server has not settled it, else off. */
export function checkingPollInterval(
  places: readonly WaitListEntry[] | undefined,
  now: Date
): number | false {
  return (places ?? []).some(place => getOfferDisplayState(place, now) === 'checking')
    ? CHECKING_POLL_MS
    : false;
}

/**
 * Where the place stands, by My Shows' own rules: a mail-in offer has no deadline (the club holds
 * it until paid), and an online offer whose time has passed is being checked, not still open.
 */
export function describeWaitlistPlace(entry: WaitListEntry, now: Date = new Date()): string {
  switch (getOfferDisplayState(entry, now)) {
    case 'offered': {
      if (entry.joinedVia === 'mail_in') return 'offered a spot, club holding it until paid';
      const when = formatOfferDeadline(entry.offerExpiresAt, entry.trialTimezone);
      return when ? `offered a spot, claim by ${when}` : 'offered a spot';
    }
    case 'checking':
      return 'offer time has passed, being checked';
    default:
      return entry.position ? `waiting, number ${entry.position}` : 'waiting';
  }
}

export function usePersonWaitlist(personId: string, dogIds: readonly string[] | undefined) {
  return useQuery({
    queryKey: summaryKey(personId, 'waitlist', dogIds ?? []),
    ...FRESH,
    // The dog list comes first: a place on their dog is theirs.
    enabled: dogIds !== undefined,
    // While an offer's time has passed, read again every 30 seconds until the server says where
    // it stands, as My Shows does; stop once none is being checked.
    refetchInterval: query => checkingPollInterval(query.state.data, new Date()),
    queryFn: async (): Promise<WaitListEntry[]> => {
      const authUserId = await fetchPersonAuthUserId(personId);
      let profileId: string | null = null;
      if (authUserId) {
        const { data, error } = await supabase
          .from('exhibitor_profiles')
          .select('id')
          .eq('auth_user_id', authUserId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        profileId = data?.id ?? null;
      }
      const filters = [`handler_id.eq.${personId}`];
      if (dogIds && dogIds.length > 0) filters.push(`dog_id.in.(${dogIds.join(',')})`);
      if (profileId) filters.push(`exhibitor_id.eq.${profileId}`);

      const { data, error } = await supabase
        .from('waitlist_entries')
        .select(WAITLIST_ENTRY_SELECT)
        .or(filters.join(','))
        .in('status', ['waiting', 'offered'])
        .order('created_at', { ascending: false })
        .limit(WAITLIST_CAP);
      if (error) throw new Error(error.message);
      return (data as unknown as WaitlistEntryRow[]).map(row =>
        mapWaitlistEntry(row, profileId ?? '')
      );
    },
  });
}
