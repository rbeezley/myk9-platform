import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { replicatedClubsTable } from '@/services/replication/ReplicatedClubsTable';

const queryKey = (clubId: string) => ['replicated-club-name', clubId] as const;

/**
 * MYK9-2612: the club's name from the clubs replica the device already holds, for a signed-in
 * viewer whose show arrived without one (the show read can precede the clubs sync, and a replica
 * show row carries no club name). Disabled for everyone else, so a guest never reads the replica.
 * Re-reads when the clubs table changes, so a late sync fills the name in.
 */
export function useReplicatedClubName(clubId: string | undefined, enabled: boolean): string {
  const queryClient = useQueryClient();
  const active = enabled && !!clubId;

  useEffect(() => {
    if (!active || !clubId) return undefined;
    return replicatedClubsTable.subscribe(() => {
      void queryClient.invalidateQueries({ queryKey: queryKey(clubId) });
    });
  }, [active, clubId, queryClient]);

  const { data } = useQuery({
    queryKey: queryKey(clubId ?? ''),
    queryFn: async () => (await replicatedClubsTable.getClubById(clubId!))?.name?.trim() ?? '',
    enabled: active,
    networkMode: 'always',
  });
  return data ?? '';
}
