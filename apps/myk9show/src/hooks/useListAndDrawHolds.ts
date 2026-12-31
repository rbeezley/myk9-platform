import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import type { WaitlistPlace } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.types';

interface Holds {
  held: ReadonlySet<string>;
  places: ReadonlyMap<string, WaitlistPlace>;
}

const NO_HOLDS: Holds = { held: new Set(), places: new Map() };

/**
 * The classes these dogs hold without an entry: a waiting or offered wait-list place, or a
 * random-draw request, and the wait-list place itself (MYK9-3889). Online-only: with no answer this
 * reports none, and the server still refuses.
 */
export function useListAndDrawHolds(dogIds: readonly string[]) {
  const [holds, setHolds] = useState<Holds>(NO_HOLDS);
  const dogKey = dogIds.join(',');

  useEffect(() => {
    let isActive = true;

    const load = async () => {
      const ids = dogKey ? dogKey.split(',') : [];
      if (ids.length === 0) {
        setHolds(NO_HOLDS);
        return;
      }
      try {
        const [waiting, drawn] = await Promise.all([
          supabase
            .from('waitlist_entries')
            .select('dog_id, class_id, status, position')
            .in('dog_id', ids)
            .in('status', ['waiting', 'offered']),
          supabase
            .from('entry_draw_requests')
            .select('dog_id, class_id')
            .in('dog_id', ids)
            .eq('status', 'requested'),
        ]);
        const error = waiting.error ?? drawn.error;
        if (error) throw error;
        if (!isActive) return;
        const key = (row: { dog_id: string; class_id: string }) => `${row.dog_id}:${row.class_id}`;
        setHolds({
          held: new Set([...(waiting.data ?? []), ...(drawn.data ?? [])].map(key)),
          places: new Map(
            (waiting.data ?? []).map(row => [
              key(row),
              {
                status: row.status === 'offered' ? 'offered' : 'waiting',
                position: row.position,
              },
            ])
          ),
        });
      } catch (error) {
        if (!isActive) return;
        logger.warn(
          'Error loading wait list and draw picks for class selection',
          'registration',
          { dogIds: ids },
          error as Error
        );
        setHolds(NO_HOLDS);
      }
    };

    void load();

    return () => {
      isActive = false;
    };
  }, [dogKey]);

  const isWaitingOrDrawn = useCallback(
    (dogId: string, classId: string) => holds.held.has(`${dogId}:${classId}`),
    [holds]
  );
  const getWaitlistPlace = useCallback(
    (dogId: string, classId: string) => holds.places.get(`${dogId}:${classId}`),
    [holds]
  );
  return { isWaitingOrDrawn, getWaitlistPlace };
}
