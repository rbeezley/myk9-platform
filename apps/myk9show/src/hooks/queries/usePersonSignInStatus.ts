/**
 * Why can this person not sign in? Asks `get_person_sign_in_status` (MYK9-2559), a
 * site-admin-only RPC (the server refuses everyone else). Online-only admin read, so a
 * direct RPC is allowed; it is not replicated.
 *
 * Returns `null` while `enabled` is false (the viewer is not a site admin, so the RPC is
 * never called). Otherwise the state is explicit: loading, ready, missing (the server has
 * no such person), or unavailable (error or offline). Unresolved is never "no account".
 */
import { useQuery } from '@tanstack/react-query';
import { withTimeout } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys } from '@/lib/queryClient';
import type {
  PersonSignInStatusRow,
  SignInStatusQuery,
} from '@/components/users/UserDetails/signInStatusRows';

const FETCH_TIMEOUT_MS = 8_000;

/** `null` when the server returns no row (unknown or deleted person). */
async function fetchPersonSignInStatus(personId: string): Promise<PersonSignInStatusRow | null> {
  const { data, error } = await withTimeout(
    supabase.rpc('get_person_sign_in_status', { p_person_id: personId }),
    FETCH_TIMEOUT_MS,
    'get_person_sign_in_status'
  );
  if (error) throw error;
  return data?.[0] ?? null;
}

export function usePersonSignInStatus(personId: string, enabled: boolean): SignInStatusQuery {
  const query = useQuery({
    queryKey: queryKeys.users.signInStatus(personId),
    queryFn: () => fetchPersonSignInStatus(personId),
    enabled: enabled && Boolean(personId),
    staleTime: 30_000,
    retry: false,
  });

  if (!enabled) return null;
  if (query.isError) return { status: 'unavailable' };
  if (query.isSuccess) {
    return query.data ? { status: 'ready', row: query.data } : { status: 'missing' };
  }
  // Offline: the query is paused, not loading. Say so rather than spin forever.
  return query.fetchStatus === 'paused' ? { status: 'unavailable' } : { status: 'loading' };
}
