import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { readLastDirectoryAccess } from './directoryAccessReconcile';
import { fetchCanReadDirectory, WAITING_RECHECK_MS } from './directoryWaitsForApproval';

/**
 * MYK9-3414: when this device had the shared directory open and the account loses it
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
  // Per tab and per account, so each open tab reloads itself. An earlier visit's record
  // counts too: after an offline start, a failed load can have kept the saved copy. It
  // is read once, before another tab or this one records the loss, so no reload loops.
  const [held, setHeld] = useState<{ userId: string; open: boolean } | null>(null);
  if (userId && held?.userId !== userId) {
    setHeld({ userId, open: readLastDirectoryAccess(userId) === true });
  } else if (userId && canRead && held && !held.open) {
    setHeld({ userId, open: true });
  }
  const lost = canRead === false && !!held?.open && held.userId === userId;

  // Ask the server once more: a role lookup that fell back to exhibitor is not a loss.
  const { data: stillOpen, dataUpdatedAt } = useQuery({
    queryKey: ['directory-access-ended', userId],
    queryFn: fetchCanReadDirectory,
    enabled: lost,
    gcTime: 0,
    retry: false,
    refetchInterval: WAITING_RECHECK_MS,
  });

  // `dataUpdatedAt`: each later denial tries again, in case the browser's "leave this
  // page?" prompt was cancelled.
  useEffect(() => {
    if (lost && stillOpen === false) window.location.reload();
  }, [lost, stillOpen, dataUpdatedAt]);
}
