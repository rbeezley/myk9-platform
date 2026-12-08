import { useQuery } from '@tanstack/react-query';
import { replicatedTrialsTable } from '@/services/replication';
import { setupSheetRegistryIds } from './setupSheetRegistries';

/**
 * Whether any trial of the show is in a registry that has a setup sheet (ASCA has none). The
 * one availability test for the Setup sheet link; Ringside's menu and the judge home both use
 * it, on the same query key so the trials are read once (MYK9-2878).
 */
export function useShowHasSetupSheet(showId: string | undefined): boolean {
  const trialsQuery = useQuery({
    queryKey: ['at-show', 'trials', showId],
    queryFn: () => replicatedTrialsTable.getTrialsByShow(showId as string),
    enabled: !!showId,
    networkMode: 'always',
  });
  return setupSheetRegistryIds((trialsQuery.data ?? []).map(trial => ({ trial }))).length > 0;
}
