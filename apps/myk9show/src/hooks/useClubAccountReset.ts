import { useEffect } from 'react';
import { supabase } from '@/services/database/supabaseClient';
import { markClubSessionStale, resetClubsOnSignOut } from '@/store/clubStore';
import { readClubSyncPrincipal } from '@/services/replication/clubSyncPrincipal';

/**
 * MYK9-2158 / MYK9-2168: the clubs replica holds one account's clubs at a time.
 * Sign-out empties it; a sign-in as an account other than the one that filled it
 * marks the session stale so the next club read syncs (and the sync empties the
 * replica first, see ReplicatedClubsTable.sync). Browse and the club page then just
 * read the replica.
 */
export function useClubAccountReset(): void {
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        void resetClubsOnSignOut();
        return;
      }
      const user = session?.user;
      if (event === 'SIGNED_IN' && user && user.is_anonymous !== true) {
        if (readClubSyncPrincipal() !== user.id) markClubSessionStale();
      }
    });
    return () => subscription.unsubscribe();
  }, []);
}
