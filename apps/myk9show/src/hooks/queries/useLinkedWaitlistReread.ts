/**
 * MYK9-3371: a followed `?waitlistOffer=` link reads its row afresh, while My Shows can still hold
 * an older copy of the list. The list stays the only source for held rows, so when the two disagree
 * the whole list is read again, once per linked read. Nothing is merged. While the list is known to
 * be out of date, a notice offers Try again; it follows the query's state, so it survives any number
 * of failed attempts.
 */
import { useEffect, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { WaitListEntry } from '@/types/waitlist-types';

const STALE_NOTICE_ID = 'waitlist-out-of-date';

function disagrees(entries: WaitListEntry[], linkId: string, linked: WaitListEntry | null) {
  const listed = entries.find(entry => entry.id === linkId);
  if (linked?.status !== 'waiting' && linked?.status !== 'offered') return !!listed;
  return listed?.status !== linked.status || listed.offerExpiresAt !== linked.offerExpiresAt;
}

/** Returns true while the link is not yet read, so the page must not settle on its row. */
export function useLinkedWaitlistReread(
  list: UseQueryResult<WaitListEntry[]>,
  linked: UseQueryResult<WaitListEntry | null>,
  linkId: string | null
): boolean {
  const [rereadFor, setRereadFor] = useState(0);
  const { refetch, isFetching, errorUpdatedAt } = list;
  const linkedReadAt = linked.dataUpdatedAt;
  const differs =
    !!linkId &&
    linked.data !== undefined &&
    list.data !== undefined &&
    disagrees(list.data, linkId, linked.data);
  const needsReread = differs && !linked.isFetching && !isFetching && rereadFor !== linkedReadAt;
  const knownStale = differs && list.isError;

  useEffect(() => {
    if (!needsReread) return;
    void refetch().finally(() => setRereadFor(linkedReadAt));
  }, [needsReread, linkedReadAt, refetch]);

  useEffect(() => {
    if (!knownStale) {
      toast.dismiss(STALE_NOTICE_ID);
      return;
    }
    if (needsReread || isFetching) return;
    toast.error('We could not refresh your waitlist.', {
      id: STALE_NOTICE_ID,
      duration: Infinity,
      action: {
        label: 'Try again',
        // Stay up until a read succeeds.
        onClick: event => {
          event.preventDefault();
          void refetch();
        },
      },
    });
  }, [knownStale, needsReread, isFetching, errorUpdatedAt, refetch]);

  useEffect(() => () => void toast.dismiss(STALE_NOTICE_ID), []);

  return !!linkId && (linked.isFetching || isFetching || needsReread || knownStale);
}
