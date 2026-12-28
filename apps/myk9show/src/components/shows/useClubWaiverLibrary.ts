/**
 * MYK9-3064 (part 3b-2): the Club waivers card's reads and saves. Which waivers the show requires
 * is written by Save Changes (MYK9-3697); the library's own changes save at once. Both refresh both the library and the show's own waiver list
 * (the one the entry wizard reads), so the next entrant sees the change.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import {
  clubWaiverLibraryKey,
  fetchClubWaiverLibrary,
  retireClubWaiver,
  saveClubWaiver,
  setShowWaivers,
} from '@/features/waivers/clubWaiverLibrary';
import { rememberShowRequiresWaivers } from '@/features/waivers/knownShowWaivers';

export function useClubWaiverLibrary(showId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: clubWaiverLibraryKey(showId),
    queryFn: async () => {
      const library = await fetchClubWaiverLibrary(showId);
      // Lets an offline clone of this show say its waivers still need copying.
      if (library.available) {
        rememberShowRequiresWaivers(
          showId,
          library.waivers.some(waiver => waiver.requiredHere)
        );
      }
      return library;
    },
    // Counts change as people enter: always re-read when the card opens.
    staleTime: 0,
    enabled: !!showId,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: clubWaiverLibraryKey(showId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.showWaivers(showId) }),
    ]);
  };

  const picks = useMutation({
    networkMode: 'always',
    mutationFn: (waiverIds: string[]) => setShowWaivers(showId, waiverIds),
    onSuccess: (_data, waiverIds) => rememberShowRequiresWaivers(showId, waiverIds.length > 0),
    onSettled: refresh,
  });

  const save = useMutation({
    mutationFn: saveClubWaiver,
    onSettled: refresh,
  });

  const retire = useMutation({
    mutationFn: retireClubWaiver,
    onSettled: refresh,
  });

  return { query, picks, save, retire };
}
