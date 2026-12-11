import { useCallback } from 'react';
import { useWizardStore } from '@/store/wizardStore';
import { useUserStore } from '@/store/userStore';
import { useTemplates } from '@/hooks/useTemplates';
import type { Show, ShowTrial } from '@/types/show-types';
import { ensureShowLoaded } from '@/services/replication/pastShowLoader';
import { getShowById } from '@/services/database/shows';
import { mapDatabaseToShow } from '@/services/mappers/showMappers';
import { buildCloneSnapshot, getCloneSourceTrials } from './cloneFromShow';

/**
 * Start (or retry) cloning a past show into the wizard. Loads every source class first, then
 * applies one atomic snapshot; a load failure leaves the draft untouched and the clone
 * `failed`. A completed show is downloaded first (MYK9-2933): a device that never opened it holds
 * the show without its trials, which would clone as a genuinely empty show. A superseded or cancelled load is discarded by the store's generation check.
 */
export function useCloneFromShow(): (show: Show) => Promise<void> {
  const { beginCloneHydration, failCloneHydration, completeCloneHydration } = useWizardStore();
  const { people } = useUserStore();
  const { templates } = useTemplates();

  return useCallback(
    async (show: Show) => {
      const generation = beginCloneHydration(show.id, show.name);
      let source = show;
      let sourceTrials: ShowTrial[];
      try {
        const loadState = await ensureShowLoaded(show.id);
        // Unavailable is not empty: stop and let the banner offer a retry.
        if (loadState === 'not-downloaded' || loadState === 'failed' || loadState === 'pending') {
          throw new Error('The show to clone is not on this device yet.');
        }
        // The picker's list copy can predate the download (a cached list with no trials for a
        // completed show), so the source is always read fresh from the replica.
        const { data, error } = await getShowById(show.id);
        if (error || !data) throw error ?? new Error('The show to clone did not load.');
        source = mapDatabaseToShow(data as Parameters<typeof mapDatabaseToShow>[0]);
        sourceTrials = await getCloneSourceTrials(source);
      } catch {
        failCloneHydration(generation);
        return;
      }
      completeCloneHydration(
        generation,
        buildCloneSnapshot({ show: source, sourceTrials, people, templates })
      );
    },
    [beginCloneHydration, failCloneHydration, completeCloneHydration, people, templates]
  );
}
