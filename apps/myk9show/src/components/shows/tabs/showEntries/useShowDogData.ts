/**
 * The show page's By dog data: the account read My Shows uses, kept in step with what the day
 * view beside it watches (MYK9-3365).
 *
 * INTENT: the two views of one show never disagree. A result entered, released or corrected
 * re-reads this one, and a check-in saved here refreshes the page's own entries read.
 *
 * @module components/shows/tabs/showEntries/useShowDogData
 */

import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import { useMyShowsEntries } from '@/pages/MyEntriesPage/modules/useMyShowsEntries';

/** A sync pass changes the replica in bursts; one re-read covers the burst. */
export const DOG_DATA_REREAD_MS = 1000;

export function useShowDogData(showId: string) {
  const data = useMyShowsEntries();
  const { updateEntryCheckIn: saveCheckIn, refreshEntries } = data;
  const queryClient = useQueryClient();

  const writes = useRef(0);
  const owed = useRef(false);
  const refreshRef = useRef(refreshEntries);
  useEffect(() => {
    refreshRef.current = refreshEntries;
  }, [refreshEntries]);

  // A read during a check-in could paint the row as it was before it: hold it until the
  // write settles.
  const reread = useCallback(() => {
    if (writes.current > 0) {
      owed.current = true;
      return;
    }
    owed.current = false;
    void refreshRef.current();
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        reread();
      }, DOG_DATA_REREAD_MS);
    };
    const options = { emitCurrent: false };
    const unsubscribes = [
      replicatedEntriesTable.subscribe(schedule, options),
      replicatedClassesTable.subscribe(schedule, options),
    ];
    return () => {
      clearTimeout(timer);
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [reread]);

  const updateEntryCheckIn = useCallback<typeof saveCheckIn>(
    async (...args) => {
      writes.current += 1;
      try {
        const version = await saveCheckIn(...args);
        void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
        return version;
      } finally {
        writes.current -= 1;
        if (owed.current) reread();
      }
    },
    [saveCheckIn, queryClient, showId, reread]
  );

  return { ...data, updateEntryCheckIn };
}
