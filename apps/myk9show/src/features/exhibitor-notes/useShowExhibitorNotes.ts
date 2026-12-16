import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchShowExhibitorNotes, type ExhibitorNote } from './exhibitorNotes';

const EMPTY: ReadonlyMap<string, ExhibitorNote> = new Map();

/**
 * MYK9-3095: the notes exhibitors left for the secretary at this show, by person. Online only;
 * while loading, offline or after a failed read it answers with no notes, so Entry Management
 * keeps working and simply shows no note markers until the read succeeds.
 *
 * It re-reads the notes whenever the page's entries change (a new form arrives, a sync lands), so
 * a new form never shows up without its note. The previous notes of the same show stay on screen
 * while the new read runs.
 */
export function useShowExhibitorNotes(
  showId: string | null | undefined,
  entries: readonly { lastUpdated?: Date | null }[]
): ReadonlyMap<string, ExhibitorNote> {
  const entriesVersion = useMemo(() => exhibitorNotesEntriesVersion(entries), [entries]);
  const query = useQuery({
    queryKey: ['exhibitor-note', 'show', showId, entriesVersion],
    queryFn: () => fetchShowExhibitorNotes(showId as string),
    enabled: !!showId,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    // Keep the last notes on screen during a re-read of the SAME show only, never across shows.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === showId ? previous : undefined,
  });
  return query.data ?? EMPTY;
}

/** A cheap fingerprint of the loaded entries: their count and newest change. */
export function exhibitorNotesEntriesVersion(
  entries: readonly { lastUpdated?: Date | null }[]
): string {
  let newest = 0;
  for (const entry of entries) {
    const time = entry.lastUpdated?.getTime() ?? 0;
    if (time > newest) newest = time;
  }
  return `${entries.length}:${newest}`;
}
