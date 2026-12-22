/**
 * The show page's By dog data: the account read My Shows uses, kept in step with the day view
 * beside it (MYK9-3365).
 *
 * INTENT: the two views of one show never disagree. Two rules, and no per-action wiring: this
 * read follows the entries and classes on the device, and the page's own entries read follows
 * this one.
 *
 * @module components/shows/tabs/showEntries/useShowDogData
 */

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import { useMyShowsEntries } from '@/pages/MyEntriesPage/modules/useMyShowsEntries';

/** A result entered, released or corrected lands as a change to one of these. */
function onDeviceChange(onChange: () => void): () => void {
  const options = { emitCurrent: false };
  const unsubscribes = [
    replicatedEntriesTable.subscribe(onChange, options),
    replicatedClassesTable.subscribe(onChange, options),
  ];
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

export function useShowDogData(showId: string) {
  const data = useMyShowsEntries(onDeviceChange);
  const { entries, isLoading, isSavingCheckIn } = data;
  const queryClient = useQueryClient();

  // Any change after the first read (a check-in, a pull, an edit, a re-read) re-reads the
  // page's entries too; again once a check-in has saved, which changes no row here.
  const loaded = useRef(false);
  useEffect(() => {
    if (isLoading) return;
    if (loaded.current) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
    }
    loaded.current = true;
  }, [entries, isSavingCheckIn, isLoading, queryClient, showId]);

  return data;
}
