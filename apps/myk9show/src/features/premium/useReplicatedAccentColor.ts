import { useQuery } from '@tanstack/react-query';
import { replicatedClubsTable } from '@/services/replication/ReplicatedClubsTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';

/**
 * MYK9-3403: the show's accent color, else the club's, from the replicas the device holds, so the
 * offline premium draft prints it. `isLoading` is true until the device has answered.
 */
export function useReplicatedAccentColor(showId: string | undefined, clubId: string) {
  const { data, isLoading } = useQuery({
    queryKey: ['replicated-accent-color', showId ?? '', clubId],
    queryFn: async () => {
      const show = await replicatedShowsTable.getShowById(showId!);
      if (show?.accentColor) return show.accentColor;
      const club = clubId ? await replicatedClubsTable.getClubById(clubId) : null;
      return club?.accentColor || null;
    },
    enabled: !!showId,
    networkMode: 'always',
  });
  return { accentColor: data ?? null, isLoading };
}
