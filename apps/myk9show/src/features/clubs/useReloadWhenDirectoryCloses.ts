import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCanReadDirectory, WAITING_RECHECK_MS } from './directoryWaitsForApproval';

/**
 * MYK9-3414: when this tab had the shared directory open and the account loses it
 * (a staff role removed, or a club's approval revoked), reload the app. A fresh start
 * already drops what the account can no longer read: the dog and registration
 * replicas rescan their ids (keeping unsent writes), the people directory is purged
 * or loaded again, and cached queries are gone with the page.
 *
 * INTENT: keep this a reload. Removing rows from a running app has to handle other
 * tabs, account switches and failed writes; each tab reloading itself does not.
 */
export function useReloadWhenDirectoryCloses(
  userId: string | null,
  canRead: boolean | undefined
): void {
  // Held per tab and per account: a fresh start, or another account, never reloads.
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (userId && canRead && openFor !== userId) setOpenFor(userId);
  const lost = !!userId && canRead === false && openFor === userId;

  // Ask the server once more: a role lookup that fell back to exhibitor is not a loss.
  const { data: stillOpen } = useQuery({
    queryKey: ['directory-access-ended', userId],
    queryFn: fetchCanReadDirectory,
    enabled: lost,
    gcTime: 0,
    retry: false,
    refetchInterval: WAITING_RECHECK_MS,
  });

  useEffect(() => {
    if (lost && stillOpen === false) window.location.reload();
  }, [lost, stillOpen]);
}
