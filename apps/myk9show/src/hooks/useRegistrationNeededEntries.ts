import { useMemo } from 'react';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { findHeldEntries } from '@/features/waiting-for-you';
import type { EntryManagementEntry } from '@/types/entry-management-types';

/**
 * The entries awaiting a registration number, for the Entries cockpit's
 * "Registration number needed" view (MYK9-1162).
 *
 * Reads only what the cockpit and the device already hold: the page's loaded
 * entries (each carrying the server's held flag), the show's trials (for the
 * registry to name) and the replica-backed dog roster (for the Add registration
 * action). No read of its own, so it works offline. `count` is undefined
 * until the trials and roster have both loaded, so the menu shows no badge
 * rather than a confident 0.
 */
export function useRegistrationNeededEntries(
  showId: string | null,
  entries: readonly EntryManagementEntry[],
  /**
   * False holds the roster read back (MYK9-2975). The roster is every dog on the system for staff,
   * so a cold device reads it only once the show's entries are on screen, never beside them.
   */
  { rosterEnabled = true }: { rosterEnabled?: boolean } = {}
) {
  const trialsQuery = useShowTrials(showId);
  const {
    dogs,
    isReady: dogsReady,
    isLoading: dogsLoading,
    rosterError,
    refetch: refetchDogs,
  } = useDogStoreCompat({ enabled: rosterEnabled });
  // The trials read is untyped rows; narrow to the two fields the rule reads.
  const trials = useMemo(
    () =>
      trialsQuery.data?.map(trial => ({
        id: String(trial.id),
        registry_id: typeof trial.registry_id === 'string' ? trial.registry_id : null,
      })),
    [trialsQuery.data]
  );

  const rows = useMemo(
    () => (trials && dogsReady ? findHeldEntries({ entries, trials, dogs }).rows : []),
    [dogs, dogsReady, entries, trials]
  );
  const isReady = Boolean(trials) && dogsReady;
  // A failed prerequisite is its own state, never "still loading": the pane shows
  // its error card with a Retry instead of a skeleton that never ends.
  const isError = !isReady && (trialsQuery.isError || Boolean(rosterError));
  const retry = () => {
    void trialsQuery.refetch();
    void refetchDogs();
  };

  // A prerequisite still on its way (not failed, not paused offline): a count waits for it.
  const isPending = trialsQuery.isLoading || (!dogsReady && dogsLoading);

  return { rows, isReady, isError, isPending, retry, count: isReady ? rows.length : undefined };
}
