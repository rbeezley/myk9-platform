/**
 * May the signed-in viewer edit this person? Asks the server's `can_edit_person()`, which
 * applies the exact rule `people_update` and `update_person_details` enforce
 * (20261013143900), so the app only offers Edit on a person whose save the server accepts.
 *
 * Without this, a secretary (who can READ every person) was offered Edit Details on a
 * person the server would refuse, and the save failed with "Permission denied" (MYK9-1134).
 *
 * The person counterpart of `useCanEditDog`, and decided the same way
 * (`canEditFromCheck`): fail open only before the server has answered. The viewer's own
 * record and a site admin are decided here, so no caller can forget them and they never
 * wait on the network. A caller passes `madeHere` for a person created in its own flow.
 */
import { useQuery } from '@tanstack/react-query';
import { withTimeout } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys } from '@/lib/queryClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { User } from '@/types/dog-types';
import { canEditFromCheck } from './useCanEditDog';

/** A stalled venue connection must not hold up an edit for longer than this. */
const CHECK_TIMEOUT_MS = 5_000;

/** `null` when the server has no such person yet (created on this device, not uploaded). */
async function fetchCanEditPerson(personId: string): Promise<boolean | null> {
  const { data, error } = await withTimeout(
    supabase.rpc('can_edit_person', { p_person_id: personId }),
    CHECK_TIMEOUT_MS,
    'can_edit_person'
  );
  if (error) throw error;
  return typeof data === 'boolean' ? data : null;
}

export function useCanEditPerson(person: Pick<User, 'id' | 'user_id'>, madeHere = false): boolean {
  const { user, hasPermission } = useAuthContext();
  const personId = person.id;
  const isSelf = Boolean(user) && (user?.id === person.user_id || user?.id === personId);
  const knownAllowed = madeHere || isSelf || hasPermission('admin:manage');
  const query = useQuery({
    // The answer depends on whether the record has a sign-in, so claiming it asks again.
    queryKey: [...queryKeys.users.canEdit(personId), person.user_id ?? null],
    queryFn: () => fetchCanEditPerson(personId),
    enabled: !knownAllowed && Boolean(personId),
    staleTime: 60_000,
    retry: false,
  });
  // MYK9-3437: someone else's signed-in record is closed unless the server says otherwise,
  // so it is not offered while the check is unanswered (offline included).
  if (person.user_id && !knownAllowed) return query.data === true;
  return canEditFromCheck({ knownAllowed, data: query.data });
}
