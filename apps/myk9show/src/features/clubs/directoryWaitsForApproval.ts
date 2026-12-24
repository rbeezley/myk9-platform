import { useQuery } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { UserRole } from '@/types/auth-types';

/**
 * MYK9-3411: the shared people/dog directory opens for a club's staff only once
 * myK9Show has approved the club (`can_read_dog_directory()`). Until then a new
 * secretary's searches return only herself and the people and dogs she added, so the
 * screens that search the directory say why instead of looking empty or broken.
 */
export const DIRECTORY_WAITS_FOR_APPROVAL_TEXT =
  'Until myK9Show approves your club, search shows only the people and dogs you add yourself.';

export const WAITING_RECHECK_MS = 5 * 60_000;

const STAFF_ROLES: readonly UserRole[] = [UserRole.SECRETARY, UserRole.CLUB_ADMIN];

/**
 * Only a secretary or club admin who is not a site admin can be waiting: a site admin
 * always reads the directory, and other roles never search it.
 */
export function mayWaitForDirectory(roles: readonly UserRole[] | null | undefined): boolean {
  if (!roles || roles.includes(UserRole.SITE_ADMIN)) return false;
  return roles.some(role => STAFF_ROLES.includes(role));
}

/**
 * What this account's roles let it read, for the device refresh (MYK9-3418): a site
 * admin reads the directory, staff get the server's answer, and everyone else does
 * not, which is recorded so a later promotion is seen. `undefined` while unknown.
 */
export function deviceDirectoryAccess(
  roles: readonly UserRole[] | null | undefined,
  staffAnswer: boolean | undefined
): boolean | undefined {
  if (!roles) return undefined;
  if (roles.includes(UserRole.SITE_ADMIN)) return true;
  return mayWaitForDirectory(roles) ? staffAnswer : false;
}

export async function fetchCanReadDirectory(): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_read_dog_directory');
  if (error) throw error;
  return data === true;
}

/**
 * The server's answer to "may this staff member read the shared directory?", for a
 * secretary or club admin who is not a site admin. `undefined` while unknown
 * (not staff, offline, loading or failed).
 */
export function useDirectoryAccess(): { userId: string | null; canRead: boolean | undefined } {
  const { userWithRoles } = useAuthContext();
  const userId = userWithRoles?.id ?? null;
  const enabled = mayWaitForDirectory(userWithRoles?.roles);
  const { data } = useQuery({
    queryKey: ['can-read-dog-directory', userId],
    queryFn: fetchCanReadDirectory,
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    // Ask again every few minutes, including after a failed check, so a change during
    // an open session is seen: an approval lifts the note and starts the full refresh,
    // and (MYK9-3414) a revoked approval reloads the app. Until the answer is known to
    // be open, ask on every focus too.
    refetchOnWindowFocus: query => (query.state.data === true ? true : 'always'),
    refetchInterval: WAITING_RECHECK_MS,
  });
  return { userId, canRead: enabled ? data : undefined };
}

/**
 * True only when the server said this staff member cannot read the directory yet.
 * Unknown (offline, loading, error) reads as false, so the note never claims a wait
 * the server did not confirm.
 */
export function useDirectoryWaitsForApproval(): boolean {
  return useDirectoryAccess().canRead === false;
}
