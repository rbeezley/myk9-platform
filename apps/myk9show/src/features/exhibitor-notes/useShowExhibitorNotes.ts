import { useQuery } from '@tanstack/react-query';
import { fetchShowExhibitorNotes, type ExhibitorNote } from './exhibitorNotes';

const EMPTY: ReadonlyMap<string, ExhibitorNote> = new Map();

/**
 * MYK9-3095: the notes exhibitors left for the secretary at this show, by person. Online only;
 * while loading, offline or after a failed read it answers with no notes, so Entry Management
 * keeps working and simply shows no note markers until the read succeeds.
 */
export function useShowExhibitorNotes(
  showId: string | null | undefined
): ReadonlyMap<string, ExhibitorNote> {
  const query = useQuery({
    queryKey: ['exhibitor-note', 'show', showId],
    queryFn: () => fetchShowExhibitorNotes(showId as string),
    enabled: !!showId,
    staleTime: 60_000,
  });
  return query.data ?? EMPTY;
}
