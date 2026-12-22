/**
 * The show page's By dog data: the account read My Shows uses, kept in step with the day view
 * beside it (MYK9-3365).
 *
 * INTENT: the two views of one show never disagree. Two rules, and no per-action wiring: this
 * read is repeated when the page's own entries for the show change, and the page's read is
 * repeated when this one's do. Another show's activity triggers neither.
 *
 * @module components/shows/tabs/showEntries/useShowDogData
 */

import { useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { useMyShowsEntries } from '@/pages/MyEntriesPage/modules/useMyShowsEntries';

export function useShowDogData(showId: string, pageRevision: string) {
  const data = useMyShowsEntries(pageRevision);
  const { entries, isLoading, isSavingCheckIn } = data;
  const queryClient = useQueryClient();

  const rows = useMemo(
    () => JSON.stringify(entries.filter(e => e.showId === showId).map(e => e.classes)),
    [entries, showId]
  );
  // Any change after the first read (a check-in, a pull, an edit) re-reads the page's entries;
  // again once a check-in has saved, which changes no row here.
  const loaded = useRef(false);
  useEffect(() => {
    if (isLoading) return;
    if (loaded.current) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
    }
    loaded.current = true;
  }, [rows, isSavingCheckIn, isLoading, queryClient, showId]);

  return data;
}
